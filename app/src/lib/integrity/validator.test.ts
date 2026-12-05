import { describe, it, expect } from "vitest";
import { IntegrityValidator, IntegrityViolation } from "./validator";
import { DEMO_CONFIG } from "@/lib/config/demo";

const v = new IntegrityValidator(DEMO_CONFIG);

describe("Point 1 — 入库校验", () => {
  it("rejects a metric with no confidence label", () => {
    expect(() => v.validateMetric({ moduleId: "m1", key: "x", value: 1 })).toThrow(IntegrityViolation);
  });

  it("rejects a measured metric that cannot be traced to a source", () => {
    expect(() =>
      v.validateMetric({ moduleId: "m1", key: "x", value: 1, confidenceLabel: "measured", sourceRefs: [] }),
    ).toThrow(/source_refs/);
  });

  it("rejects a real metric with no source refs", () => {
    expect(() =>
      v.validateMetric({ moduleId: "m1", key: "x", value: 1, confidenceLabel: "real" }),
    ).toThrow(/source_refs/);
  });

  it("allows an estimated metric without source refs", () => {
    expect(() =>
      v.validateMetric({ moduleId: "m1", key: "x", value: 1, confidenceLabel: "estimated" }),
    ).not.toThrow();
  });

  it("passes a properly labeled and sourced metric through unchanged", () => {
    const out = v.validateMetric({
      moduleId: "m1",
      key: "ai_mention_rate",
      value: 0.42,
      confidenceLabel: "measured",
      sourceRefs: ["raw-1"],
    });
    expect(out.value).toBe(0.42);
    expect(out.confidenceLabel).toBe("measured");
  });
});

describe("Point 5 — 缺失校验 (no fabrication)", () => {
  it("strips any value from a not-collected metric", () => {
    const out = v.validateMetric({
      moduleId: "m12",
      key: "ice",
      confidenceLabel: "measured",
      notCollected: true,
      notCollectedReason: "SERP 未采集",
    });
    expect(out.value).toBeNull();
    expect(out.confidenceLabel).toBe("estimated");
  });

  it("refuses a not-collected metric that smuggles in a number", () => {
    expect(() =>
      v.validateMetric({ moduleId: "m12", key: "ice", value: 0, notCollected: true }),
    ).toThrow(/禁止用默认值当证据/);
  });

  it("refuses a not-collected metric carrying a JSON value", () => {
    expect(() =>
      v.validateMetric({ moduleId: "m12", key: "x", valueJson: { a: 1 }, notCollected: true }),
    ).toThrow(IntegrityViolation);
  });
});

describe("Point 2 — 口径校验", () => {
  const base = { moduleId: "m1", key: "rate", confidenceLabel: "measured" as const, sourceRefs: ["r"] };

  it("blocks summing metrics whose dims disagree", () => {
    expect(() =>
      v.assertSameBasis(
        [
          { ...base, dims: { funnel_layer: "purchase" }, value: 1 },
          { ...base, dims: { funnel_layer: "pain_point" }, value: 2 },
        ],
        ["funnel_layer"],
      ),
    ).toThrow(/跨口径求和被拒绝/);
  });

  it("allows aggregation when the basis matches", () => {
    expect(() =>
      v.assertSameBasis(
        [
          { ...base, dims: { funnel_layer: "purchase", engine: "a" }, value: 1 },
          { ...base, dims: { funnel_layer: "purchase", engine: "b" }, value: 2 },
        ],
        ["funnel_layer"],
      ),
    ).not.toThrow();
  });

  it("treats a missing dim as its own distinct basis", () => {
    expect(() =>
      v.assertSameBasis(
        [
          { ...base, dims: { funnel_layer: "purchase" }, value: 1 },
          { ...base, dims: {}, value: 2 },
        ],
        ["funnel_layer"],
      ),
    ).toThrow();
  });

  it("is a no-op for a single metric", () => {
    expect(() => v.assertSameBasis([{ ...base, value: 1 }], ["funnel_layer"])).not.toThrow();
  });
});

describe("Point 3 — 因果校验", () => {
  const f = (statement: string, r: number) => ({
    moduleId: "m6",
    title: "t",
    statement,
    confidenceLabel: "measured" as const,
    correlationR: r,
  });

  it("rewrites Chinese causal verbs below the threshold", () => {
    const out = v.validateFinding(f("发稿导致搜索热度上升, 并带动 BSR", 0.3));
    expect(out.statement).not.toContain("导致");
    expect(out.statement).not.toContain("带动");
    expect(out.statement).toContain("相关·非因果");
  });

  it("rewrites English causal verbs below the threshold", () => {
    const out = v.validateFinding(f("The campaign caused a spike and drove sales", 0.2));
    expect(out.statement).not.toMatch(/\bcaused\b/);
    expect(out.statement).toContain("co-occurred with");
  });

  it("preserves causal language at or above the threshold", () => {
    const out = v.validateFinding(f("发稿导致搜索热度上升", 0.75));
    expect(out.statement).toContain("导致");
    expect(out.statement).not.toContain("非因果");
  });

  it("treats strong negative correlation as strong", () => {
    const out = v.validateFinding(f("降价导致排名改善", -0.8));
    expect(out.statement).toContain("导致");
  });

  it("uses the configured threshold, not a hard-coded 0.6", () => {
    const strict = new IntegrityValidator({
      integrity_rules: { ...DEMO_CONFIG.integrity_rules, causation_r_threshold: 0.9 },
    });
    const out = strict.validateFinding(f("发稿导致上升", 0.75));
    expect(out.statement).not.toContain("导致");
  });
});

describe("Point 4 — 语料校验", () => {
  it("attaches a disclaimer when corpora differ", () => {
    const out = v.validateFinding({
      moduleId: "m10",
      title: "t",
      statement: "本品声量高于竞品",
      confidenceLabel: "measured",
      corpusTypes: ["self_pr", "organic_media"],
    });
    expect(out.statement).toContain("语料口径不一致");
  });

  it("stays silent when corpora match", () => {
    const out = v.validateFinding({
      moduleId: "m10",
      title: "t",
      statement: "本品声量高于竞品",
      confidenceLabel: "measured",
      corpusTypes: ["organic_media", "organic_media"],
    });
    expect(out.statement).not.toContain("语料口径不一致");
  });
});

describe("Point 6 — 呈现校验", () => {
  it("throws when the render layer receives an unlabeled metric", () => {
    expect(() => v.assertRenderable({ key: "ai_mention_rate" })).toThrow(/渲染时缺少可信度标签/);
  });

  it("passes a labeled metric", () => {
    expect(() => v.assertRenderable({ confidenceLabel: "sample", key: "x" })).not.toThrow();
  });
});

describe("threshold accessor", () => {
  it("exposes the configured causation threshold for the UI", () => {
    expect(v.causationThreshold).toBe(0.6);
  });
});
