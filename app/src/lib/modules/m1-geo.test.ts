import { describe, it, expect } from "vitest";
import { M1GeoModule } from "./m1-geo";
import { ModuleEngine, type RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

const stubLLM = {} as LLMClient;

const integrity = new IntegrityValidator(DEMO_CONFIG);

let seq = 0;
function record(o: {
  questionId: string;
  engine: string;
  engineType?: "web_retrieval" | "training_knowledge";
  mentioned: boolean;
  rank?: number | null;
  officialCited?: boolean;
  sentiment?: "pos" | "neu" | "neg" | null;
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
      engineType: o.engineType ?? "web_retrieval",
      answerText: "…",
      annotation: {
        mentioned: o.mentioned,
        rank: o.rank ?? null,
        officialCited: o.officialCited ?? false,
        sentiment: o.sentiment ?? null,
        brandsRanked: o.brandsRanked ?? [],
        citedDomains: o.citedDomains ?? [],
      },
    },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function ctx(rawRecords: RawRecordRow[]): RunContext {
  return {
    runId: "run-1",
    config: DEMO_CONFIG,
    rawRecords,
    llm: stubLLM,
    integrity,
    upstream: new Map(),
  };
}

const BRAND = DEMO_CONFIG.brand.name;
const Q = DEMO_CONFIG.question_set.map((q) => q.id);

describe("M1 GEO module", () => {
  it("reports 未采集 rather than zeros when nothing was collected", () => {
    const r = new M1GeoModule().analyze(ctx([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toHaveLength(0);
    expect(r.findings[0].title).toBe("未采集");
  });

  it("computes core metrics from annotated answers", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, officialCited: true, brandsRanked: [BRAND] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, brandsRanked: ["Samsung"] }),
    ];
    const r = new M1GeoModule().analyze(ctx(rows));
    const m = (key: string) => r.metrics.find((x) => x.key === key && x.dims?.scope === "all_engines");

    expect(m("ai_mention_rate")?.value).toBe(0.5);
    expect(m("avg_rank")?.value).toBe(1);
    expect(m("official_cite_rate")?.value).toBe(0.5);
    expect(m("geo_score")?.value).toBeGreaterThan(0);
  });

  it("labels every metric and gives it traceable source refs", () => {
    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 2, brandsRanked: [BRAND] })];
    const r = new M1GeoModule().analyze(ctx(rows));

    expect(r.metrics.length).toBeGreaterThan(0);
    for (const metric of r.metrics) {
      // Must survive the integrity gate — this is the real assertion.
      expect(() => integrity.validateMetric(metric)).not.toThrow();
      expect(metric.confidenceLabel).toBeTruthy();
      expect(metric.sourceRefs!.length).toBeGreaterThan(0);
    }
  });

  it("marks the run estimated when no engine actually retrieved from the web", () => {
    const rows = [
      record({ questionId: Q[0], engine: "DeepSeek", engineType: "training_knowledge", mentioned: true, rank: 1, brandsRanked: [BRAND] }),
    ];
    const r = new M1GeoModule().analyze(ctx(rows));
    expect(r.data.confidence).toBe("estimated");
    expect(r.metrics.every((m) => m.confidenceLabel === "estimated")).toBe(true);
  });

  it("marks the run measured when a web_retrieval engine participated", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", engineType: "web_retrieval", mentioned: true, rank: 1, brandsRanked: [BRAND] }),
      record({ questionId: Q[0], engine: "DeepSeek", engineType: "training_knowledge", mentioned: false }),
    ];
    expect(new M1GeoModule().analyze(ctx(rows)).data.confidence).toBe("measured");
  });

  describe("覆盖 vs 排位 diagnosis", () => {
    const diag = (r: ReturnType<M1GeoModule["analyze"]>) =>
      r.findings.find((f) => f.title.includes("主矛盾") || f.title.includes("双弱") || f.title.includes("健康"));

    it("diagnoses low coverage when rarely mentioned but well ranked", () => {
      // mentioned in 1 of 5, but at rank 1
      const rows = [
        record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, brandsRanked: [BRAND] }),
        ...Q.slice(1, 5).map((q) => record({ questionId: q, engine: "Perplexity", mentioned: false })),
      ];
      expect(diag(new M1GeoModule().analyze(ctx(rows)))!.title).toContain("覆盖不足");
    });

    it("diagnoses poor ranking when often mentioned but ranked low", () => {
      const rows = Q.slice(0, 5).map((q) =>
        record({ questionId: q, engine: "Perplexity", mentioned: true, rank: 8, brandsRanked: ["Samsung", BRAND] }),
      );
      expect(diag(new M1GeoModule().analyze(ctx(rows)))!.title).toContain("排位靠后");
    });

    it("flags critical when coverage and rank are both weak", () => {
      const rows = [
        record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 9, brandsRanked: [BRAND] }),
        ...Q.slice(1, 5).map((q) => record({ questionId: q, engine: "Perplexity", mentioned: false })),
      ];
      const f = diag(new M1GeoModule().analyze(ctx(rows)))!;
      expect(f.title).toContain("双弱");
      expect(f.severity).toBe("critical");
    });

    it("reports healthy when coverage and rank are both strong", () => {
      const rows = Q.slice(0, 5).map((q) =>
        record({ questionId: q, engine: "Perplexity", mentioned: true, rank: 1, brandsRanked: [BRAND] }),
      );
      expect(diag(new M1GeoModule().analyze(ctx(rows)))!.title).toContain("健康");
    });
  });

  it("turns absent high-citation domains into prioritised suggestions", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com", "rtings.com"] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
      record({ questionId: Q[2], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: ["cnet.com"], brandsRanked: [BRAND] }),
    ];
    const r = new M1GeoModule().analyze(ctx(rows));

    const top = r.suggestions[0];
    expect(top.targetSurface).toBe("rtings.com");
    expect(top.priority).toBeGreaterThan(0);
    expect(top.dualEngine).toBe(true);
    // cnet.com had the brand present — not a gap, so no suggestion for it
    expect(r.suggestions.some((s) => s.targetSurface === "cnet.com")).toBe(false);
  });

  it("builds a question × engine matrix that distinguishes 未采集 from 未提及", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1 }),
      record({ questionId: Q[0], engine: "Gemini", mentioned: false }),
      // Q[1] × Gemini deliberately absent
      record({ questionId: Q[1], engine: "Perplexity", mentioned: true, rank: 7 }),
    ];
    const r = new M1GeoModule().analyze(ctx(rows));
    const matrix = r.data.matrix as { colLabels: string[]; cells: (string | undefined)[][] };

    const gi = matrix.colLabels.indexOf("Gemini");
    const pi = matrix.colLabels.indexOf("Perplexity");
    expect(matrix.cells[0][pi]).toBe("full");
    expect(matrix.cells[0][gi]).toBe("none"); // asked, not mentioned
    expect(matrix.cells[1][gi]).toBeUndefined(); // never asked — must not read as "none"
    expect(matrix.cells[1][pi]).toBe("part");
  });

  it("keeps funnel layers as separate dims so they cannot be summed", () => {
    const rows = Q.slice(0, 4).map((q) => record({ questionId: q, engine: "Perplexity", mentioned: true, rank: 2 }));
    const r = new M1GeoModule().analyze(ctx(rows));
    const layerMetrics = r.metrics.filter((m) => m.key === "funnel_layer_appearance");

    expect(layerMetrics.length).toBeGreaterThan(0);
    expect(layerMetrics.every((m) => m.dims?.funnel_layer)).toBe(true);
    if (layerMetrics.length > 1) {
      expect(() => integrity.assertSameBasis(layerMetrics, ["funnel_layer"])).toThrow();
    }
  });

  it("flags a funnel break when a whole layer is absent", () => {
    const rows = Q.slice(0, 6).map((q) => record({ questionId: q, engine: "Perplexity", mentioned: false }));
    const r = new M1GeoModule().analyze(ctx(rows));
    expect(r.findings.some((f) => f.title === "漏斗断层")).toBe(true);
  });
});

describe("ModuleEngine", () => {
  it("isolates a failing module instead of aborting the run", async () => {
    const engine = new ModuleEngine();
    engine.register({
      id: "boom",
      name: "explodes",
      requires: [],
      analyze() {
        throw new Error("collector exploded");
      },
    });
    engine.register(new M1GeoModule());

    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1 })];
    const results = await engine.runAll({
      runId: "run-1",
      config: DEMO_CONFIG,
      rawRecords: rows,
      llm: stubLLM,
      integrity,
    });

    expect(results.get("boom")!.notCollected).toBeDefined();
    // M1 still produced real metrics despite the sibling failure
    expect(results.get("m1")!.metrics.length).toBeGreaterThan(0);
  });

  it("detects dependency cycles", async () => {
    const engine = new ModuleEngine();
    engine.register({ id: "a", name: "a", requires: ["b"], analyze: () => ({}) as never });
    engine.register({ id: "b", name: "b", requires: ["a"], analyze: () => ({}) as never });
    await expect(
      engine.runAll({ runId: "r", config: DEMO_CONFIG, rawRecords: [], llm: stubLLM, integrity }),
    ).rejects.toThrow(/cycle/);
  });
});
