import { describe, it, expect } from "vitest";
import { M12SeoModule, attackability } from "./m12-seo";
import { X1DiagnosisModule } from "./x1-diagnosis";
import { M1GeoModule } from "./m1-geo";
import { M2MindwordModule } from "./m2-mindword";
import { M3CompetitorModule } from "./m3-competitor";
import type { ModuleResult, RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";
import type { SerpPayload } from "@/lib/collectors/serp";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const stubLLM = {} as LLMClient;
const OFFICIAL = DEMO_CONFIG.brand.official_domains[0];

let seq = 0;
function serp(o: Partial<SerpPayload> & { term: string }): RawRecordRow {
  const payload: SerpPayload = {
    term: o.term,
    intent: o.intent ?? "commercial",
    domains: o.domains ?? ["rtings.com", "cnet.com", "bestbuy.com"],
    brandRanked: o.brandRanked ?? false,
    brandPosition: o.brandPosition ?? null,
    paa: o.paa ?? [],
    features: o.features ?? [],
    // `??` would swallow an explicit null, which is exactly the case several
    // tests need (volume unknown). Check for the key instead.
    monthlyVolume: "monthlyVolume" in o ? (o.monthlyVolume as number | null) : 10000,
    volumeConfidence: o.volumeConfidence ?? "estimated",
  };
  return {
    id: `serp-${++seq}`,
    runId: "run-1",
    collector: "serp.llm",
    sourceType: "serp",
    key: o.term,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "estimated",
  } as RawRecordRow;
}

function ctx(rows: RawRecordRow[], config = DEMO_CONFIG): RunContext {
  return {
    runId: "run-1",
    config,
    rawRecords: rows,
    llm: stubLLM,
    integrity,
    upstream: new Map(),
  };
}

describe("attackability heuristic", () => {
  const base: SerpPayload = {
    term: "t",
    intent: "commercial",
    domains: ["blog.com", "news.com"],
    brandRanked: false,
    brandPosition: null,
    paa: [],
    features: [],
    monthlyVolume: 1000,
    volumeConfidence: "estimated",
  };

  it("stays within [0,1]", () => {
    const entrenched = {
      ...base,
      domains: ["amazon.com", "bestbuy.com", "walmart.com", "target.com", "reddit.com"],
    };
    const v = attackability(entrenched);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(1);
  });

  it("rises when there is an open PAA block", () => {
    expect(attackability({ ...base, paa: ["a", "b", "c"] })).toBeGreaterThan(attackability(base));
  });

  it("falls when retail giants dominate the top 5", () => {
    const hard = { ...base, domains: ["amazon.com", "bestbuy.com", "walmart.com"] };
    expect(attackability(hard)).toBeLessThan(attackability(base));
  });

  it("rises when the brand already ranks — the ground is provably winnable", () => {
    expect(attackability({ ...base, brandRanked: true })).toBeGreaterThan(attackability(base));
  });
});

describe("M12 SEO module", () => {
  it("reports 未采集 when no SERP was collected", () => {
    const r = new M12SeoModule().analyze(ctx([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toHaveLength(0);
  });

  it("reports 未采集 when the config declares no keywords", () => {
    const emptyKw = { ...DEMO_CONFIG, keyword_set: [] };
    const r = new M12SeoModule().analyze(ctx([serp({ term: "x" })], emptyKw));
    expect(r.notCollected?.reason).toContain("keyword_set");
  });

  it("computes ICE per keyword and every metric survives the integrity gate", () => {
    const rows = [
      serp({ term: "best gaming TV", intent: "commercial", monthlyVolume: 10000 }),
      serp({ term: "buy OLED TV", intent: "transactional", monthlyVolume: 4000 }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));

    const iceMetrics = r.metrics.filter((m) => m.key === "ice");
    expect(iceMetrics).toHaveLength(2);
    for (const m of r.metrics) {
      expect(() => integrity.validateMetric(m)).not.toThrow();
    }
  });

  it("marks ICE as not-collected when volume is unknown, rather than scoring 0", () => {
    const rows = [serp({ term: "unknown vol", monthlyVolume: null })];
    const r = new M12SeoModule().analyze(ctx(rows));
    const m = r.metrics.find((x) => x.key === "ice")!;

    expect(m.notCollected).toBe(true);
    expect(integrity.validateMetric(m).value).toBeNull();
    // and it must not appear in the attack list
    expect(r.suggestions.some((s) => s.targetSurface === "unknown vol")).toBe(false);
  });

  it("weights transactional intent above informational at equal volume", () => {
    const rows = [
      serp({ term: "buy", intent: "transactional", monthlyVolume: 10000 }),
      serp({ term: "what is", intent: "informational", monthlyVolume: 10000 }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    const byTerm = new Map(
      r.metrics.filter((m) => m.key === "ice").map((m) => [m.dims!.term, m.value as number]),
    );
    expect(byTerm.get("buy")!).toBeGreaterThan(byTerm.get("what is")!);
  });

  it("excludes already-ranking keywords from the attack list", () => {
    const rows = [
      serp({ term: "already won", brandRanked: true, brandPosition: 2, monthlyVolume: 90000 }),
      serp({ term: "not yet", brandRanked: false, monthlyVolume: 5000 }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    expect(r.suggestions.some((s) => s.targetSurface === "already won")).toBe(false);
    expect(r.suggestions.some((s) => s.targetSurface === "not yet")).toBe(true);
  });

  it("sums lost demand only over unranked keywords and flags it as a floor", () => {
    const rows = [
      serp({ term: "a", brandRanked: false, monthlyVolume: 1000 }),
      serp({ term: "b", brandRanked: true, monthlyVolume: 5000 }),
      serp({ term: "c", brandRanked: false, monthlyVolume: null }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    const lost = r.metrics.find((m) => m.key === "lost_demand")!;

    expect(lost.value).toBe(1000); // b excluded (ranked), c unknown
    expect(lost.confidenceLabel).toBe("estimated"); // a floor, not a measurement
    expect(r.findings.some((f) => f.title.includes("下限"))).toBe(true);
  });

  it("detects 占品牌名丢品类需求", () => {
    const rows = [
      serp({ term: "auralis qx9", intent: "navigational", brandRanked: true, brandPosition: 1 }),
      serp({ term: "auralis tv", intent: "navigational", brandRanked: true, brandPosition: 1 }),
      ...["best tv", "best gaming tv", "oled vs mini led", "tv for bright room"].map((t) =>
        serp({ term: t, intent: "commercial", brandRanked: false }),
      ),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    const f = r.findings.find((x) => x.title === "占品牌名, 丢品类需求");

    expect(f).toBeDefined();
    expect(f!.severity).toBe("critical");
  });

  it("does not fire that diagnosis when category coverage is healthy", () => {
    const rows = [
      serp({ term: "brand", intent: "navigational", brandRanked: true }),
      serp({ term: "best tv", intent: "commercial", brandRanked: true }),
      serp({ term: "best oled", intent: "commercial", brandRanked: true }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    expect(r.findings.some((x) => x.title === "占品牌名, 丢品类需求")).toBe(false);
  });

  it("computes category_keyword_ranked over non-navigational terms only", () => {
    const rows = [
      serp({ term: "brand name", intent: "navigational", brandRanked: true }),
      serp({ term: "cat a", intent: "commercial", brandRanked: true }),
      serp({ term: "cat b", intent: "commercial", brandRanked: false }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    const m = r.metrics.find((x) => x.key === "category_keyword_ranked")!;
    // 1 of 2 non-navigational — the navigational win must not inflate it
    expect(m.value).toBe(0.5);
  });

  it("flags a SERP dominated by one domain", () => {
    const rows = ["a", "b", "c", "d"].map((t) =>
      serp({ term: t, domains: ["amazon.com", "x.com", "y.com"] }),
    );
    const r = new M12SeoModule().analyze(ctx(rows));
    expect(r.findings.some((f) => f.title.includes("单一域名主导"))).toBe(true);
  });

  it("builds landing-page blueprints and a deduped PAA pool", () => {
    const rows = [
      serp({ term: "a", monthlyVolume: 50000, paa: ["Q1", "Q2"] }),
      serp({ term: "b", monthlyVolume: 20000, paa: ["Q2", "Q3"] }),
    ];
    const r = new M12SeoModule().analyze(ctx(rows));
    const paa = r.data.paaPool as string[];

    expect(paa.sort()).toEqual(["Q1", "Q2", "Q3"]);
    expect((r.data.blueprints as unknown[]).length).toBeGreaterThan(0);
  });

  it("marks SERP-derived suggestions as dual-engine", () => {
    const r = new M12SeoModule().analyze(ctx([serp({ term: "x", monthlyVolume: 1000 })]));
    expect(r.suggestions.every((s) => s.dualEngine)).toBe(true);
  });
});

describe("X1 rule ② now converges with M12 present", () => {
  function runX1(serpRows: RawRecordRow[], aiRows: RawRecordRow[]) {
    const rows = [...serpRows, ...aiRows];
    const upstream = new Map<string, ModuleResult>();
    const c = ctx(rows);
    upstream.set("m1", new M1GeoModule().analyze(c));
    upstream.set("m2", new M2MindwordModule().analyze(c));
    upstream.set("m3", new M3CompetitorModule().analyze(c));
    upstream.set("m12", new M12SeoModule().analyze(c));
    return new X1DiagnosisModule().analyze({ ...c, upstream });
  }

  const aiRecord = (questionId: string, mentioned: boolean): RawRecordRow => {
    const q = DEMO_CONFIG.question_set.find((x) => x.id === questionId)!;
    return {
      id: `ai-${++seq}`,
      runId: "run-1",
      collector: "ai_engine.perplexity",
      sourceType: "ai_answer",
      key: questionId,
      payload: {
        questionId,
        questionText: q.text,
        funnelLayer: q.funnel_layer,
        mindwordClass: q.mindword_class ?? null,
        engine: "Perplexity",
        engineType: "web_retrieval",
        answerText: "…",
        annotation: {
          mentioned,
          rank: mentioned ? 1 : null,
          officialCited: false,
          sentiment: null,
          brandsRanked: mentioned ? [DEMO_CONFIG.brand.name] : [],
          citedDomains: [],
        },
      },
      objectRef: null,
      fetchedAt: new Date(),
      confidenceLabel: "measured",
    } as RawRecordRow;
  };

  it("no longer reports 数据不足 for the SEO ∩ GEO rule", () => {
    const categoryQ = DEMO_CONFIG.question_set.filter(
      (q) => q.funnel_layer === "category_discovery",
    );
    const r = runX1(
      [serp({ term: "best tv", intent: "commercial", brandRanked: false })],
      categoryQ.map((q) => aiRecord(q.id, false)),
    );

    const d2 = r.findings.find((f) => f.title.startsWith("诊断②"))!;
    expect(d2.title).not.toContain("数据不足");
    expect(r.data.missingModules as string[]).not.toContain("M12 (SEO 关键词战场)");
  });

  it("escalates to critical when the brand is absent on both search and AI", () => {
    const categoryQ = DEMO_CONFIG.question_set.filter(
      (q) => q.funnel_layer === "category_discovery",
    );
    const r = runX1(
      ["best tv", "top tv 2026"].map((t) =>
        serp({ term: t, intent: "commercial", brandRanked: false }),
      ),
      categoryQ.map((q) => aiRecord(q.id, false)),
    );

    const d2 = r.findings.find((f) => f.title.startsWith("诊断②"))!;
    expect(d2.severity).toBe("critical");
    expect(d2.statement).toContain("双引擎");
  });
});
