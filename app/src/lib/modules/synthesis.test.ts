import { describe, it, expect } from "vitest";
import { generatePrescriptions, prescriptionsToCsv } from "./x2-prescriptions";
import { X1DiagnosisModule } from "./x1-diagnosis";
import { M2MindwordModule } from "./m2-mindword";
import { M3CompetitorModule } from "./m3-competitor";
import { M1GeoModule } from "./m1-geo";
import type { ModuleResult, RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const stubLLM = {} as LLMClient;
const BRAND = DEMO_CONFIG.brand.name;
const Q = DEMO_CONFIG.question_set.map((q) => q.id);

let seq = 0;
function record(o: {
  questionId: string;
  engine: string;
  mentioned: boolean;
  rank?: number | null;
  officialCited?: boolean;
  brandsRanked?: string[];
  citedDomains?: string[];
}): RawRecordRow {
  const q = DEMO_CONFIG.question_set.find((x) => x.id === o.questionId);
  return {
    id: `raw-${++seq}`,
    runId: "run-1",
    collector: `ai_engine.${o.engine}`,
    sourceType: "ai_answer",
    key: o.questionId,
    payload: {
      questionId: o.questionId,
      questionText: q?.text ?? o.questionId,
      funnelLayer: q?.funnel_layer ?? "comparison",
      mindwordClass: q?.mindword_class ?? null,
      engine: o.engine,
      engineType: "web_retrieval",
      answerText: "…",
      annotation: {
        mentioned: o.mentioned,
        rank: o.rank ?? null,
        officialCited: o.officialCited ?? false,
        sentiment: null,
        brandsRanked: o.brandsRanked ?? [],
        citedDomains: o.citedDomains ?? [],
      },
    },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function ctxWith(rows: RawRecordRow[], upstream = new Map<string, ModuleResult>()): RunContext {
  return { runId: "run-1", config: DEMO_CONFIG, rawRecords: rows, llm: stubLLM, integrity, upstream };
}

describe("X2 prescription generator", () => {
  const mod = (id: string, suggestions: ModuleResult["suggestions"]): ModuleResult => ({
    moduleId: id,
    metrics: [],
    findings: [],
    displayHints: [],
    suggestions,
    data: {},
  });

  it("merges suggestions that target the same surface", () => {
    const modules = new Map<string, ModuleResult>([
      ["m1", mod("m1", [{ action: "在 rtings.com 铺内容", targetSurface: "rtings.com", sourceModule: "m1", priority: 10, dualEngine: true }])],
      ["x1", mod("x1", [{ action: "在 rtings.com 建立内容存在 (跨模块收敛)", targetSurface: "rtings.com", sourceModule: "x1", priority: 20, dualEngine: true }])],
    ]);
    const out = generatePrescriptions(modules);
    expect(out).toHaveLength(1);
    expect(out[0].sourceModules).toEqual(["m1", "x1"]);
    // keeps the strongest priority, then boosts for convergence
    expect(out[0].priority).toBeGreaterThan(20);
    // keeps the more specific phrasing
    expect(out[0].action).toContain("跨模块收敛");
  });

  it("ranks dual-engine actions above single-engine ones", () => {
    const modules = new Map<string, ModuleResult>([
      ["m1", mod("m1", [
        { action: "single", targetSurface: "a.com", sourceModule: "m1", priority: 99, dualEngine: false },
        { action: "dual", targetSurface: "b.com", sourceModule: "m1", priority: 10, dualEngine: true },
      ])],
    ]);
    const out = generatePrescriptions(modules);
    expect(out[0].action).toBe("dual");
  });

  it("sorts by priority within the same engine class", () => {
    const modules = new Map<string, ModuleResult>([
      ["m1", mod("m1", [
        { action: "low", targetSurface: "a.com", sourceModule: "m1", priority: 5, dualEngine: true },
        { action: "high", targetSurface: "b.com", sourceModule: "m1", priority: 50, dualEngine: true },
      ])],
    ]);
    expect(generatePrescriptions(modules).map((p) => p.action)).toEqual(["high", "low"]);
  });

  it("starts every prescription as todo with a stable id", () => {
    const modules = new Map<string, ModuleResult>([
      ["m1", mod("m1", [{ action: "x", targetSurface: "a.com", sourceModule: "m1", priority: 1 }])],
    ]);
    const out = generatePrescriptions(modules);
    expect(out[0].status).toBe("todo");
    expect(out[0].id).toBe("presc-1");
  });

  it("exports CSV with escaped quotes", () => {
    const modules = new Map<string, ModuleResult>([
      ["m1", mod("m1", [{ action: 'say "hi"', targetSurface: "a.com", sourceModule: "m1", priority: 1, evidence: "e" }])],
    ]);
    const csv = prescriptionsToCsv(generatePrescriptions(modules));
    expect(csv.split("\n")[0]).toContain("动作");
    expect(csv).toContain('""hi""');
  });

  it("returns an empty list when no module suggested anything", () => {
    expect(generatePrescriptions(new Map())).toEqual([]);
  });
});

describe("M2 mindword module", () => {
  it("classifies coverage into the four states", () => {
    const mw = DEMO_CONFIG.mindword_taxonomy[0].name;
    const qs = DEMO_CONFIG.question_set.filter((q) => q.mindword_class === mw);
    if (qs.length === 0) return; // demo config guarantees mapping, but stay defensive

    const rows = qs.map((q) => record({ questionId: q.id, engine: "Perplexity", mentioned: true, rank: 1 }));
    const r = new M2MindwordModule().analyze(ctxWith(rows));
    const states = r.data.states as { name: string; state: string }[];
    expect(states.find((s) => s.name === mw)!.state).toBe("承接");
  });

  it("marks unasked mindwords as not collected rather than zero", () => {
    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1 })];
    const r = new M2MindwordModule().analyze(ctxWith(rows));
    const unasked = r.metrics.filter((m) => m.notCollected);
    expect(unasked.length).toBeGreaterThan(0);
    // Not-collected metrics must carry no fabricated value.
    for (const m of unasked) expect(integrity.validateMetric(m).value).toBeNull();
  });

  it("reports 未采集 with no AI data at all", () => {
    expect(new M2MindwordModule().analyze(ctxWith([])).notCollected).toBeDefined();
  });
});

describe("M3 competitor module", () => {
  it("derives competitor rates from the same answers and denominator", () => {
    const comp = DEMO_CONFIG.competitors[0].name;
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, brandsRanked: [BRAND, comp] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, brandsRanked: [comp] }),
    ];
    const r = new M3CompetitorModule().analyze(ctxWith(rows));
    const table = r.data.table as { name: string; mentionRate: number | null; isOwn: boolean }[];

    expect(table.find((t) => t.isOwn)!.mentionRate).toBe(50);
    expect(table.find((t) => t.name === comp)!.mentionRate).toBe(100);
  });

  it("computes the relative gap in ppt", () => {
    const comp = DEMO_CONFIG.competitors[0].name;
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, brandsRanked: [comp] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, brandsRanked: [comp] }),
    ];
    const r = new M3CompetitorModule().analyze(ctxWith(rows));
    const gap = r.metrics.find((m) => m.key === "relative_mention_gap" && m.dims?.brand === comp);
    expect(gap?.value).toBe(100);
  });

  it("discloses that own and competitor figures come from different derivations", () => {
    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, brandsRanked: [BRAND] })];
    const r = new M3CompetitorModule().analyze(ctxWith(rows));
    const f = r.findings.find((x) => x.corpusTypes);
    expect(f).toBeDefined();
    const validated = integrity.validateFinding(f!);
    expect(validated.statement).toContain("语料口径不一致");
  });
});

describe("X1 diagnosis engine", () => {
  function withM1M2M3(rows: RawRecordRow[]) {
    const upstream = new Map<string, ModuleResult>();
    const c = ctxWith(rows, upstream);
    upstream.set("m1", new M1GeoModule().analyze(c));
    upstream.set("m2", new M2MindwordModule().analyze(c));
    upstream.set("m3", new M3CompetitorModule().analyze(c));
    return new X1DiagnosisModule().analyze(ctxWith(rows, upstream));
  }

  it("produces the coverage-vs-rank diagnosis", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, brandsRanked: [BRAND] }),
      ...Q.slice(1, 5).map((q) => record({ questionId: q, engine: "Perplexity", mentioned: false })),
    ];
    const r = withM1M2M3(rows);
    const d1 = r.findings.find((f) => f.title.includes("诊断①"))!;
    expect(d1.statement).toContain("主矛盾在覆盖");
  });

  it("states which modules were missing instead of implying full coverage", () => {
    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1 })];
    const r = withM1M2M3(rows);
    // M12/M6/M8 are not registered in this build
    expect((r.data.missingModules as string[]).length).toBeGreaterThan(0);
    expect(r.findings.some((f) => f.title.includes("数据不足"))).toBe(true);
    expect(r.findings.some((f) => f.title === "诊断覆盖面说明")).toBe(true);
  });

  it("merges source gaps across modules into convergence points", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
    ];
    const r = withM1M2M3(rows);
    const conv = r.data.convergence as { domain: string; score: number }[];
    expect(conv[0].domain).toBe("rtings.com");
    expect(conv[0].score).toBeGreaterThan(0);
  });

  it("excludes domains where the brand is already present", () => {
    const rows = [
      // brand absent on rtings → a real gap
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
      // brand present on cnet → cited, but not a gap
      record({ questionId: Q[1], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: ["cnet.com"], brandsRanked: [BRAND] }),
    ];
    const r = withM1M2M3(rows);
    const conv = r.data.convergence as { domain: string; score: number }[];

    expect(conv.some((c) => c.domain === "rtings.com")).toBe(true);
    expect(conv.some((c) => c.domain === "cnet.com")).toBe(false);
    expect(conv.every((c) => c.score > 0)).toBe(true);
    // and no prescription tells us to go somewhere we already are
    expect(r.suggestions.some((s) => s.targetSurface === "cnet.com")).toBe(false);
  });

  it("ranks convergent gaps by score rather than a flat constant", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["big.com", "big.com", "small.com"] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["big.com"] }),
    ];
    const r = withM1M2M3(rows);
    const byDomain = new Map(r.suggestions.map((s) => [s.targetSurface, s.priority]));
    expect(byDomain.get("big.com")!).toBeGreaterThan(byDomain.get("small.com")!);
  });

  it("softens causal language when correlation is below threshold", () => {
    const f = {
      moduleId: "x1",
      title: "test",
      statement: "发稿导致 BSR 上升",
      confidenceLabel: "measured" as const,
      correlationR: 0.3,
    };
    const out = integrity.validateFinding(f);
    expect(out.statement).not.toContain("导致");
    expect(out.statement).toContain("相关·非因果");
  });

  it("leaves causal language intact above threshold", () => {
    const f = {
      moduleId: "x1",
      title: "test",
      statement: "发稿导致 BSR 上升",
      confidenceLabel: "measured" as const,
      correlationR: 0.85,
    };
    expect(integrity.validateFinding(f).statement).toContain("导致");
  });
});
