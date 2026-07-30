import { describe, it, expect } from "vitest";
import { M9CleaningModule } from "./m9-cleaning";
import type { RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const BRAND = DEMO_CONFIG.brand.name;

let seq = 0;

/** A well-formed PR/media article. */
function pr(o: {
  brandScope?: string;
  domain?: string;
  title?: string;
  text?: string;
  url?: string;
}): RawRecordRow {
  const n = ++seq;
  return {
    id: `pr-${n}`,
    runId: "run-1",
    collector: "pr.sample",
    sourceType: "pr",
    key: o.brandScope ?? BRAND,
    payload: {
      brandScope: o.brandScope ?? BRAND,
      url: o.url ?? `https://${o.domain ?? "cnet.com"}/a-${n}`,
      domain: o.domain ?? "cnet.com",
      title: o.title ?? `TV article ${n}`,
      text: o.text ?? `A review of the newest TV models.`,
    },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "sample",
  } as RawRecordRow;
}

/** A product review — first-party buyer text, NO url/domain. */
function review(): RawRecordRow {
  const n = ++seq;
  return {
    id: `rev-${n}`,
    runId: "run-1",
    collector: "ecom.sample",
    sourceType: "review",
    key: "ASIN-1",
    payload: { asin: "ASIN-1", brandScope: BRAND, stars: 5, text: "Great TV", verified: true },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "sample",
  } as RawRecordRow;
}

function ctx(rows: RawRecordRow[], llm?: Partial<LLMClient>): RunContext {
  return {
    runId: "run-1",
    config: DEMO_CONFIG,
    rawRecords: rows,
    llm: (llm ?? {}) as LLMClient,
    integrity,
    upstream: new Map(),
  };
}

describe("M9 input selection", () => {
  it("reports 未采集 when there is no PR corpus", async () => {
    const r = await new M9CleaningModule().analyze(ctx([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toHaveLength(0);
  });

  /**
   * Regression: reviews were once included alongside PR. They carry no
   * url/domain, so the funnel threw mid-run and the whole module degraded to
   * "not collected" — which silently took M10 down with it.
   */
  it("ignores product reviews entirely — they are not media articles", async () => {
    const r = await new M9CleaningModule().analyze(ctx([review(), review(), review()]));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("未采集");
  });

  it("does not crash when reviews sit alongside a valid PR corpus", async () => {
    const rows = [pr({}), pr({ domain: "tomsguide.com" }), review(), review()];
    const r = await new M9CleaningModule().analyze(ctx(rows));

    expect(r.notCollected).toBeUndefined();
    // Denominator counts the 2 articles only, never the 2 reviews.
    const retention = r.data.retention as { raw: number }[];
    expect(retention.reduce((n, x) => n + x.raw, 0)).toBe(2);
  });

  it("skips malformed articles loudly rather than dropping them silently", async () => {
    const broken = pr({});
    (broken.payload as Record<string, unknown>).domain = undefined;

    const r = await new M9CleaningModule().analyze(ctx([pr({}), broken]));
    expect(r.findings.some((f) => f.title.includes("结构不符"))).toBe(true);
  });

  it("reports a contract mismatch when every article is malformed", async () => {
    const broken = pr({});
    (broken.payload as Record<string, unknown>).url = undefined;

    const r = await new M9CleaningModule().analyze(ctx([broken]));
    expect(r.notCollected?.reason).toContain("Document 契约不一致");
  });
});

describe("M9 funnel output", () => {
  it("emits a retention rate per brand scope with traceable refs", async () => {
    const comp = DEMO_CONFIG.competitors[0].name;
    const rows = [
      pr({ brandScope: BRAND }),
      pr({ brandScope: BRAND, domain: "tomsguide.com" }),
      pr({ brandScope: comp, domain: "techradar.com" }),
    ];
    const r = await new M9CleaningModule().analyze(ctx(rows));

    const rates = r.metrics.filter((m) => m.key === "retention_rate");
    expect(rates).toHaveLength(2);
    for (const m of r.metrics) {
      expect(() => integrity.validateMetric(m)).not.toThrow();
    }
  });

  it("keeps per-stage counts on distinct dims so stages cannot be summed", async () => {
    const r = await new M9CleaningModule().analyze(ctx([pr({}), pr({ domain: "x.com" })]));
    const stages = r.metrics.filter((m) => m.key === "clean_stage_removed");

    expect(stages.length).toBeGreaterThan(1);
    expect(stages.every((m) => m.dims?.stage)).toBe(true);
    expect(() => integrity.assertSameBasis(stages, ["stage"])).toThrow();
  });

  it("removes blacklisted domains and syndicated reprints", async () => {
    const rows = [
      pr({ title: "Brand launches TV", domain: "cnet.com" }),
      pr({ title: "Brand launches TV", domain: "tomsguide.com" }), // syndication
      pr({ title: "Deal roundup", domain: "slickdeals.net", text: "TV coupon codes" }),
    ];
    const r = await new M9CleaningModule().analyze(ctx(rows));
    const samples = r.data.samples as { stage: string }[];

    expect(samples.some((s) => s.stage === "dedup")).toBe(true);
    expect(samples.some((s) => s.stage === "domain_blacklist")).toBe(true);
  });

  it("discloses the three-layer basis when no classifier is wired", async () => {
    const r = await new M9CleaningModule().analyze(ctx([pr({})]));
    const f = r.findings.find((x) => x.title.includes("语义层未运行"));
    expect(f?.severity).toBe("warn");
  });

  it("runs the semantic layer when a classifier is available", async () => {
    const r = await new M9CleaningModule().analyze(
      ctx([pr({}), pr({ domain: "x.com" })], {
        classifyRelevance: async () => ({ relevant: false, reason: "off topic" }),
      }),
    );
    expect(r.findings.some((x) => x.title.includes("语义层未运行"))).toBe(false);
    const samples = r.data.samples as { stage: string }[];
    expect(samples.some((s) => s.stage === "semantic_llm")).toBe(true);
  });

  /** M10 reads this; an empty corpus there means M10 must refuse to run. */
  it("exposes cleanResults for M10 to consume", async () => {
    const r = await new M9CleaningModule().analyze(ctx([pr({})]));
    expect(Array.isArray(r.data.cleanResults)).toBe(true);
    expect((r.data.cleanResults as unknown[]).length).toBeGreaterThan(0);
  });
});
