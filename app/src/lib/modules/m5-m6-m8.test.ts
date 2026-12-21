import { describe, it, expect } from "vitest";
import { M5PrModule, classifyMediaTier, type PrPayload } from "./m5-pr";
import { M6AttributionModule, MIN_SERIES_POINTS, rollingMean, type TrendPayload } from "./m6-attribution";
import { M8CampaignModule, MIN_BSR_POINTS, type EcomPayload } from "./m8-campaign";
import { X1DiagnosisModule } from "./x1-diagnosis";
import { laggedPearson } from "./metrics";
import type { ModuleResult, RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const stubLLM = {} as LLMClient;
const BRAND = DEMO_CONFIG.brand.name;
const R_THRESHOLD = DEMO_CONFIG.integrity_rules.causation_r_threshold;

let seq = 0;

/** Day 0 = 2026-05-01, so fixtures read as plain offsets. */
const DAY0 = Date.parse("2026-05-01T00:00:00Z");
const day = (i: number): string => new Date(DAY0 + i * 86_400_000).toISOString().slice(0, 10);

function pr(o: Partial<PrPayload> & { domain: string }): RawRecordRow {
  const payload: PrPayload = {
    brandScope: o.brandScope ?? BRAND,
    domain: o.domain,
    title: o.title ?? "generic lineup update",
    url: o.url ?? `https://${o.domain}/a-${seq}`,
    text: o.text,
    // `??` would swallow an explicit undefined, which several tests need
    // (an article with no date must stay out of the cadence series).
    publishedAt: "publishedAt" in o ? o.publishedAt : `${day(0)}T09:00:00Z`,
  };
  return {
    id: `pr-${++seq}`,
    runId: "run-1",
    collector: "pr.test",
    sourceType: "pr",
    key: payload.brandScope,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function trend(term: string, values: number[], startDay = 0): RawRecordRow {
  const payload: TrendPayload = {
    term,
    series: values.map((value, i) => ({ date: day(startDay + i), value })),
  };
  return {
    id: `trend-${++seq}`,
    runId: "run-1",
    collector: "trend.test",
    sourceType: "trend",
    key: term,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function ecom(o: {
  asin: string;
  brandScope?: string;
  bsr: number[];
  startDay?: number;
}): RawRecordRow {
  const payload: EcomPayload = {
    asin: o.asin,
    brandScope: o.brandScope ?? BRAND,
    bsrSeries: o.bsr.map((bsr, i) => ({ date: day((o.startDay ?? 0) + i), bsr })),
  };
  return {
    id: `ecom-${++seq}`,
    runId: "run-1",
    collector: "ecom.test",
    sourceType: "ecom",
    key: o.asin,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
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

/** Assert every metric a module emitted survives the integrity gate. */
function expectAllMetricsValid(r: ModuleResult): void {
  expect(r.metrics.length).toBeGreaterThan(0);
  for (const m of r.metrics) {
    expect(() => integrity.validateMetric(m), `${m.moduleId}.${m.key}`).not.toThrow();
    // Point 1: labelled and sourced, always.
    const v = integrity.validateMetric(m);
    expect(v.confidenceLabel).toBeTruthy();
    expect(Array.isArray(v.sourceRefs)).toBe(true);
  }
}

// ---------------------------------------------------------------------------
// M5
// ---------------------------------------------------------------------------

describe("M5 media tiering", () => {
  it("classifies known domains from the documented map", () => {
    expect(classifyMediaTier("cnet.com")).toBe("顶级媒体");
    expect(classifyMediaTier("rtings.com")).toBe("垂直媒体");
    expect(classifyMediaTier("prnewswire.com")).toBe("聚合转载");
  });

  it("normalises www. and resolves a known publisher's subdomain to its parent tier", () => {
    expect(classifyMediaTier("WWW.CNET.com")).toBe("顶级媒体");
    expect(classifyMediaTier("reviews.cnet.com")).toBe("顶级媒体");
  });

  it("returns 其他 for an unknown domain rather than guessing a tier", () => {
    expect(classifyMediaTier("some-random-blog.example")).toBe("其他");
    // Substring lookalikes must NOT inherit a tier.
    expect(classifyMediaTier("notcnet.com")).toBe("其他");
  });
});

describe("M5 PR module", () => {
  it("reports 未采集 when no PR records were collected", () => {
    const r = new M5PrModule().analyze(ctx([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toHaveLength(0);
  });

  it("counts pr_volume per 主体 and keeps dims distinct so scopes cannot be summed", () => {
    const rows = [
      pr({ domain: "cnet.com" }),
      pr({ domain: "cnet.com" }),
      pr({ domain: "cnet.com", brandScope: "Samsung" }),
    ];
    const r = new M5PrModule().analyze(ctx(rows));
    const volumes = r.metrics.filter((m) => m.key === "pr_volume");

    expect(volumes).toHaveLength(2);
    const byScope = new Map(volumes.map((m) => [m.dims!.brand_scope, m.value]));
    expect(byScope.get(BRAND)).toBe(2);
    expect(byScope.get("Samsung")).toBe(1);

    // Point 2: two scopes are different populations — summing must be refused.
    expect(() => integrity.assertSameBasis(volumes, ["brand_scope"])).toThrow(/跨口径求和被拒绝/);
  });

  it("splits pr_tier_share by (主体 × 分级) and blocks cross-tier summing", () => {
    const rows = [
      pr({ domain: "cnet.com" }),
      pr({ domain: "rtings.com" }),
      pr({ domain: "prnewswire.com" }),
      pr({ domain: "who-knows.example" }),
    ];
    const r = new M5PrModule().analyze(ctx(rows));
    const shares = r.metrics.filter((m) => m.key === "pr_tier_share" && m.dims!.brand_scope === BRAND);

    expect(shares).toHaveLength(4); // all four tiers always reported
    for (const s of shares) {
      expect(s.dims).toHaveProperty("brand_scope");
      expect(s.dims).toHaveProperty("tier");
      expect(s.value).toBeCloseTo(0.25, 5);
    }
    expect(() => integrity.assertSameBasis(shares, ["tier"])).toThrow(/dim "tier"/);
  });

  it("attributes pr_per_sku only on an explicit SKU token, never by category words", () => {
    const sku = DEMO_CONFIG.brand.product_skus[0].sku; // AURALIS-QX9-65
    const rows = [
      pr({ domain: "cnet.com", title: `${sku} review: a great TV` }),
      // Category words only — must NOT be attributed to any SKU.
      pr({ domain: "cnet.com", title: "the best TV lineup of 2026" }),
    ];
    const r = new M5PrModule().analyze(ctx(rows));
    const perSku = new Map(
      r.metrics.filter((m) => m.key === "pr_per_sku").map((m) => [m.dims!.sku, m.value]),
    );

    expect(perSku.get(sku)).toBe(1);
    expect(r.data.unattributed).toBe(1);
  });

  it("emits pr_daily_cadence as a valueJson series and excludes undated articles", () => {
    const rows = [
      pr({ domain: "cnet.com", publishedAt: `${day(1)}T09:00:00Z` }),
      pr({ domain: "cnet.com", publishedAt: `${day(1)}T18:00:00Z` }),
      pr({ domain: "cnet.com", publishedAt: `${day(3)}T09:00:00Z` }),
      // No date: must not be bucketed onto the run date, which would fake a peak.
      pr({ domain: "cnet.com", publishedAt: undefined }),
    ];
    const r = new M5PrModule().analyze(ctx(rows));
    const cadence = r.metrics.find((m) => m.key === "pr_daily_cadence")!;

    expect(cadence.value).toBeUndefined();
    expect(cadence.valueJson).toEqual([
      { date: day(1), count: 2 },
      { date: day(3), count: 1 },
    ]);
    expect(r.data.undatedCount).toBe(1);
    expect(r.findings.some((f) => f.title.includes("缺发布日期"))).toBe(true);
  });

  it("marks the cadence metric not-collected when no article carries a date", () => {
    const rows = [pr({ domain: "cnet.com", publishedAt: undefined })];
    const r = new M5PrModule().analyze(ctx(rows));
    const cadence = r.metrics.find((m) => m.key === "pr_daily_cadence")!;

    expect(cadence.notCollected).toBe(true);
    // Point 5: not-collected carries no value at all — not a zero-length array.
    expect(integrity.validateMetric(cadence).valueJson).toBeNull();
  });

  it("flags bursty cadence when the top 3 days carry the bulk of the volume", () => {
    const rows = [
      // 12 articles on 3 days, 6 more spread over 9 days.
      ...Array.from({ length: 4 }, () => pr({ domain: "cnet.com", publishedAt: `${day(1)}T09:00:00Z` })),
      ...Array.from({ length: 4 }, () => pr({ domain: "cnet.com", publishedAt: `${day(2)}T09:00:00Z` })),
      ...Array.from({ length: 4 }, () => pr({ domain: "cnet.com", publishedAt: `${day(3)}T09:00:00Z` })),
      ...Array.from({ length: 6 }, (_, i) => pr({ domain: "cnet.com", publishedAt: `${day(10 + i)}T09:00:00Z` })),
    ];
    const r = new M5PrModule().analyze(ctx(rows));

    expect(r.findings.some((f) => f.title.includes("脉冲式集中"))).toBe(true);
    const top3 = r.metrics.find((m) => m.key === "pr_cadence_top3_share")!;
    expect(top3.value).toBeCloseTo(12 / 18, 5);
  });

  it("calls an evenly-spread schedule 分散平稳", () => {
    const rows = Array.from({ length: 20 }, (_, i) =>
      pr({ domain: "cnet.com", publishedAt: `${day(i)}T09:00:00Z` }),
    );
    const r = new M5PrModule().analyze(ctx(rows));
    expect(r.findings.some((f) => f.title.includes("分散平稳"))).toBe(true);
  });

  it("names the dominant tier and warns when syndication dominates", () => {
    const rows = Array.from({ length: 5 }, () => pr({ domain: "prnewswire.com" }));
    const r = new M5PrModule().analyze(ctx(rows));
    const f = r.findings.find((x) => x.title.includes("聚合转载"))!;

    expect(f).toBeDefined();
    expect(f.severity).toBe("warn");
    expect(r.suggestions.some((s) => s.action.includes("垂直评测源"))).toBe(true);
  });

  it("reports unclassified-domain coverage instead of silently absorbing it", () => {
    const rows = Array.from({ length: 3 }, () => pr({ domain: "unknown-outlet.example" }));
    const r = new M5PrModule().analyze(ctx(rows));
    expect(r.findings.some((f) => f.title.includes("域名未分级"))).toBe(true);
  });

  it("passes every metric through the integrity gate", () => {
    const rows = [
      pr({ domain: "cnet.com" }),
      pr({ domain: "rtings.com", brandScope: "TCL" }),
      pr({ domain: "unknown.example", publishedAt: undefined }),
    ];
    expectAllMetricsValid(new M5PrModule().analyze(ctx(rows)));
  });
});

// ---------------------------------------------------------------------------
// M6
// ---------------------------------------------------------------------------

describe("rollingMean", () => {
  it("stays index-aligned and averages only the trailing window", () => {
    expect(rollingMean([1, 2, 3, 4], 2)).toEqual([1, 1.5, 2.5, 3.5]);
  });
});

describe("M6 attribution module", () => {
  it("reports 未采集 with no PR records", () => {
    const r = new M6AttributionModule().analyze(ctx([trend("best tv 2026", Array(30).fill(50))]));
    expect(r.notCollected?.reason).toContain("PR");
  });

  it("reports 未采集 with no trend records", () => {
    const r = new M6AttributionModule().analyze(ctx([pr({ domain: "cnet.com" })]));
    expect(r.notCollected?.reason).toContain("trend");
  });

  it("reports 未采集 when PR records carry no publishedAt", () => {
    const rows = [
      pr({ domain: "cnet.com", publishedAt: undefined }),
      trend("best tv 2026", Array(30).fill(50)),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));
    expect(r.notCollected?.reason).toContain("publishedAt");
  });

  it("REFUSES to correlate a series shorter than the minimum, naming round 2", () => {
    // 3 overlapping points — laggedPearson would happily return an r here.
    const rows = [
      pr({ domain: "cnet.com", publishedAt: `${day(0)}T09:00:00Z` }),
      pr({ domain: "cnet.com", publishedAt: `${day(1)}T09:00:00Z` }),
      trend("best tv 2026", [10, 20, 30]),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));

    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain(`≥${MIN_SERIES_POINTS}`);
    expect(r.notCollected!.reason).toContain("第 2 轮");
    // And crucially: no correlation metric escaped.
    expect(r.metrics).toHaveLength(0);
  });

  it("recovers a planted lag and exposes it under the exact key X1 reads", () => {
    // Plant a 5-day transmission: heat rises 5 days after each publishing pulse.
    const PLANTED_LAG = 5;
    const N = 60;
    const prDays = [5, 6, 20, 21, 40, 41];
    const heat = Array.from({ length: N }, (_, i) => {
      const lifted = prDays.some((d) => i - PLANTED_LAG - d >= 0 && i - PLANTED_LAG - d <= 2);
      return 50 + (lifted ? 60 : 0);
    });

    const rows = [
      ...prDays.flatMap((d) =>
        Array.from({ length: 3 }, () => pr({ domain: "cnet.com", publishedAt: `${day(d)}T09:00:00Z` })),
      ),
      trend("best tv 2026", heat),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));

    expect(r.notCollected).toBeUndefined();
    const peak = r.metrics.find((m) => m.key === "lag_corr_peak")!;
    expect(peak).toBeDefined();
    expect(typeof peak.value).toBe("number");

    // The causal 7-day rolling mean delays the driver's own peak, which pulls
    // the argmax a few days earlier than the true delay (documented in the
    // module). Assert the recovered lag lands in a band around the planted
    // value, not a spuriously exact match.
    const lag = r.data.peakLag as number;
    expect(lag).toBeGreaterThanOrEqual(PLANTED_LAG - 4);
    expect(lag).toBeLessThanOrEqual(PLANTED_LAG + 2);
    // A planted signal must produce a strong positive correlation.
    expect(r.data.peakR as number).toBeGreaterThan(0.5);

    // And the recovered peak must be the true argmax of the scan curve.
    const curve = r.metrics.find((m) => m.key === "lag_corr_series")!.valueJson as {
      lag: number;
      r: number;
    }[];
    const argmax = curve.reduce((a, b) => (Math.abs(b.r) > Math.abs(a.r) ? b : a));
    expect(argmax.lag).toBe(lag);
  });

  it("softens the causal verb when the correlation is weak", () => {
    // Pure noise against a steady drip: no real relationship, so |r| < threshold.
    const N = 40;
    const heat = Array.from({ length: N }, (_, i) => 50 + ((i * 37) % 23) - 11);
    const rows = [
      ...Array.from({ length: 12 }, (_, i) =>
        pr({ domain: "cnet.com", publishedAt: `${day(i * 3)}T09:00:00Z` }),
      ),
      trend("best tv 2026", heat),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));

    const raw = r.findings.find((f) => f.title.startsWith("发稿→搜索"))!;
    expect(Math.abs(raw.correlationR!)).toBeLessThan(R_THRESHOLD);
    // The un-validated draft still says 导致 — that is what makes the rewrite
    // observable rather than a no-op.
    expect(raw.statement).toContain("导致");

    const validated = integrity.validateFinding(raw);
    expect(validated.statement).not.toContain("导致");
    expect(validated.statement).toContain("与…同步");
    expect(validated.statement).toContain("相关·非因果");
  });

  it("leaves causal wording intact when the correlation clears the threshold", () => {
    // A driver the outcome tracks 1:1 at lag 0 — r ≈ 1.
    const N = 40;
    const prDays = Array.from({ length: N }, (_, i) => i).filter((i) => i % 7 < 3);
    const heat = Array.from({ length: N }, (_, i) => 40 + (i % 7 < 3 ? 40 : 0));
    const rows = [
      ...prDays.map((d) => pr({ domain: "cnet.com", publishedAt: `${day(d)}T09:00:00Z` })),
      trend("best tv 2026", heat),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));
    const f = r.findings.find((x) => x.title.startsWith("发稿→搜索"))!;

    if (Math.abs(f.correlationR!) >= R_THRESHOLD) {
      expect(integrity.validateFinding(f).statement).toContain("导致");
    }
  });

  it("keeps lag_corr metric dims distinct from other pairs", () => {
    // Publish on every 3rd day so the driver actually varies — a constant driver
    // has zero variance and Pearson is undefined.
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => i)
        .filter((i) => i % 3 === 0)
        .map((i) => pr({ domain: "cnet.com", publishedAt: `${day(i)}T09:00:00Z` })),
      trend("best tv 2026", Array.from({ length: 30 }, (_, i) => 40 + (i % 5) * 6)),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));

    for (const m of r.metrics.filter((x) => x.key.startsWith("lag_corr"))) {
      expect(m.dims).toHaveProperty("pair");
    }
    expectAllMetricsValid(r);
  });

  it("agrees with laggedPearson — the module does not reimplement the maths", () => {
    const N = 40;
    const heat = Array.from({ length: N }, (_, i) => 50 + Math.round(20 * Math.sin(i / 4)));
    // Start PR at day 0 so the module's overlap window is exactly days 0..N-1,
    // making the hand-built reconstruction below directly comparable.
    const prDays = Array.from({ length: N }, (_, i) => i).filter((i) => i % 4 === 0);
    const rows = [
      ...prDays.map((d) => pr({ domain: "cnet.com", publishedAt: `${day(d)}T09:00:00Z` })),
      trend("t", heat),
    ];
    const r = new M6AttributionModule().analyze(ctx(rows));

    // The window is the INTERSECTION of the two series, so it ends at the last
    // PR day (36) rather than the last trend day — beyond it the driver is
    // unobserved, and extending it would mean zero-filling an unknown.
    const lastPrDay = prDays[prDays.length - 1];
    const windowLen = lastPrDay + 1;
    expect(r.data.seriesLength).toBe(windowLen);

    const driver = rollingMean(
      Array.from({ length: windowLen }, (_, i) => (prDays.includes(i) ? 1 : 0)),
      7,
    );
    const expected = laggedPearson(driver, heat.slice(0, windowLen), 14)!;
    expect(r.data.peakLag).toBe(expected.lag);
    expect(r.data.peakR as number).toBeCloseTo(expected.r, 6);
  });
});

// ---------------------------------------------------------------------------
// M8
// ---------------------------------------------------------------------------

describe("M8 campaign module", () => {
  const steadyHeat = (n = 30) => trend("best tv 2026", Array.from({ length: n }, () => 50));

  it("reports 未采集 with no trend records", () => {
    const r = new M8CampaignModule().analyze(ctx([ecom({ asin: "A1", bsr: [100, 90, 80, 70] })]));
    expect(r.notCollected?.reason).toContain("trend");
  });

  it("reports 未采集 with no ecom records", () => {
    const r = new M8CampaignModule().analyze(ctx([steadyHeat()]));
    expect(r.notCollected?.reason).toContain("ecom");
  });

  it("treats a FALLING BSR as a POSITIVE delta — lower BSR is a better rank", () => {
    const rows = [steadyHeat(), ecom({ asin: "A1", bsr: [1000, 900, 700, 500] })];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const d = r.metrics.find((m) => m.key === "bsr_delta" && m.dims!.brand_scope === BRAND)!;

    expect(d.value).toBeGreaterThan(0);
    // edge = floor(4/4) = 1, so (1000 − 500)/1000.
    expect(d.value).toBeCloseTo(0.5, 5);
  });

  it("treats a RISING BSR as a NEGATIVE delta — a worse rank", () => {
    const rows = [steadyHeat(), ecom({ asin: "A1", bsr: [500, 700, 900, 1000] })];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const d = r.metrics.find((m) => m.key === "bsr_delta" && m.dims!.brand_scope === BRAND)!;

    expect(d.value).toBeLessThan(0);
    expect(d.value).toBeCloseTo((500 - 1000) / 500, 5);
  });

  it("marks bsr_delta not-collected on a too-short series instead of using the snapshot", () => {
    const rows = [steadyHeat(), ecom({ asin: "A1", bsr: [500, 480] })];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const d = r.metrics.find((m) => m.key === "bsr_delta")!;

    expect(d.notCollected).toBe(true);
    expect(d.notCollectedReason).toContain(`≥${MIN_BSR_POINTS}`);
    expect(integrity.validateMetric(d).value).toBeNull();
    expect(r.findings.some((f) => f.title.includes("序列过短"))).toBe(true);
  });

  it("keeps bsr_delta dims per 主体 so ranks across brands cannot be summed", () => {
    const rows = [
      steadyHeat(),
      ecom({ asin: "A1", brandScope: BRAND, bsr: [900, 800, 700, 600] }),
      ecom({ asin: "C1", brandScope: "Samsung", bsr: [100, 120, 140, 160] }),
    ];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const deltas = r.metrics.filter((m) => m.key === "bsr_delta");

    expect(deltas).toHaveLength(2);
    for (const d of deltas) expect(d.dims).toHaveProperty("brand_scope");
    expect(() => integrity.assertSameBasis(deltas, ["brand_scope"])).toThrow(/跨口径求和被拒绝/);
  });

  it("emits search_peak_ratio and marks it not-collected on a stub series", () => {
    const rows = [trend("t", [10, 20]), ecom({ asin: "A1", bsr: [900, 800, 700, 600] })];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const p = r.metrics.find((m) => m.key === "search_peak_ratio")!;

    expect(p.notCollected).toBe(true);
    expect(integrity.validateMetric(p).value).toBeNull();
  });

  it("declares the loop closed only when heat rose AND rank improved", () => {
    // Heat: second half clearly above the first. BSR: falling = improving.
    const heat = trend("t", [...Array(15).fill(40), ...Array(15).fill(80)]);
    const rows = [heat, ecom({ asin: "A1", bsr: Array.from({ length: 30 }, (_, i) => 1000 - i * 20) })];
    const r = new M8CampaignModule().analyze(ctx(rows));

    const f = r.findings.find((x) => x.title.includes("闭环"))!;
    expect(f.title).toContain("成立");
    // 共变 ≠ 因果 must be stated in the closed-loop conclusion itself.
    expect(f.statement).toContain("共变");
  });

  it("refuses the closed-loop verdict when heat rose but rank did not", () => {
    const heat = trend("t", [...Array(15).fill(40), ...Array(15).fill(80)]);
    const rows = [heat, ecom({ asin: "A1", bsr: Array.from({ length: 30 }, (_, i) => 500 + i * 10) })];
    const r = new M8CampaignModule().analyze(ctx(rows));

    const f = r.findings.find((x) => x.title.includes("闭环"))!;
    expect(f.title).toContain("未成立");
    expect(f.statement).toContain("转化端");
    expect(r.suggestions.some((s) => s.action.includes("转化端"))).toBe(true);
  });

  it("reports 不可判定 rather than a verdict when one leg is missing", () => {
    const heat = trend("t", [...Array(15).fill(40), ...Array(15).fill(80)]);
    const rows = [heat, ecom({ asin: "A1", bsr: [500, 480] })]; // BSR too short
    const r = new M8CampaignModule().analyze(ctx(rows));

    const f = r.findings.find((x) => x.title.includes("闭环"))!;
    expect(f.title).toContain("不可判定");
    expect(f.statement).toContain("不能用 0 代替");
  });

  it("attaches correlationR so weak co-movement cannot be written as causation", () => {
    const heat = trend("t", Array.from({ length: 30 }, (_, i) => 50 + ((i * 17) % 19)));
    const rows = [heat, ecom({ asin: "A1", bsr: Array.from({ length: 30 }, (_, i) => 900 - i * 5) })];
    const r = new M8CampaignModule().analyze(ctx(rows));

    const corr = r.metrics.find((m) => m.key === "search_bsr_corr" && m.dims!.brand_scope === BRAND)!;
    expect(typeof corr.value).toBe("number");

    const f = r.findings.find((x) => x.title.includes("闭环"))!;
    if (f.correlationR != null && Math.abs(f.correlationR) < R_THRESHOLD) {
      const validated = integrity.validateFinding(f);
      expect(validated.statement).toContain("相关·非因果");
    }
  });

  it("flags a competitor's downturn as a window to spend into", () => {
    const rows = [
      steadyHeat(),
      ecom({ asin: "A1", brandScope: BRAND, bsr: [800, 790, 780, 770] }),
      ecom({ asin: "C1", brandScope: "Samsung", bsr: [100, 200, 300, 400] }),
    ];
    const r = new M8CampaignModule().analyze(ctx(rows));

    expect(r.findings.some((f) => f.title.includes("Samsung 榜位下行"))).toBe(true);
    expect(r.suggestions.some((s) => s.targetSurface === "Samsung")).toBe(true);
  });

  it("tells the panel to render BSR on a reversed log axis", () => {
    const rows = [steadyHeat(), ecom({ asin: "A1", bsr: [900, 800, 700, 600] })];
    const r = new M8CampaignModule().analyze(ctx(rows));
    const hint = r.displayHints.find((h) => h.dataKey === "bsrChart")!;

    expect(hint.props).toMatchObject({ scale: "log", reversed: true });
  });

  it("passes every metric through the integrity gate", () => {
    const rows = [
      steadyHeat(),
      ecom({ asin: "A1", brandScope: BRAND, bsr: [900, 800, 700, 600] }),
      ecom({ asin: "C1", brandScope: "TCL", bsr: [100, 110] }),
    ];
    expectAllMetricsValid(new M8CampaignModule().analyze(ctx(rows)));
  });
});

// ---------------------------------------------------------------------------
// X1 rule ③
// ---------------------------------------------------------------------------

describe("X1 rule ③ converges once M6 and M8 are present", () => {
  function runX1(rows: RawRecordRow[]) {
    const c = ctx(rows);
    const upstream = new Map<string, ModuleResult>();
    upstream.set("m5", new M5PrModule().analyze(c));
    upstream.set("m6", new M6AttributionModule().analyze(c));
    upstream.set("m8", new M8CampaignModule().analyze(c));
    return new X1DiagnosisModule().analyze({ ...c, upstream });
  }

  /** PR + trend with a planted lag, plus an improving BSR — a closed loop. */
  function closedLoopRows(): RawRecordRow[] {
    const N = 60;
    const prDays = [5, 6, 20, 21, 40, 41];
    const heat = Array.from({ length: N }, (_, i) =>
      50 + (prDays.some((d) => i - 5 - d >= 0 && i - 5 - d <= 2) ? 60 : 0),
    );
    return [
      ...prDays.flatMap((d) =>
        Array.from({ length: 3 }, () => pr({ domain: "cnet.com", publishedAt: `${day(d)}T09:00:00Z` })),
      ),
      trend("best tv 2026", heat),
      ecom({ asin: "A1", bsr: Array.from({ length: N }, (_, i) => 1000 - i * 8) }),
    ];
  }

  it("no longer reports 数据不足 for the closed-loop rule", () => {
    const r = runX1(closedLoopRows());
    const d3 = r.findings.find((f) => f.title.startsWith("诊断③"))!;

    expect(d3.title).not.toContain("数据不足");
    expect(d3.statement).toContain("r=");
    expect(r.data.missingModules as string[]).not.toContain("M6 (滞后归因) / M8 (战役闭环)");
  });

  it("still reports 数据不足 when the series is too short to correlate", () => {
    const rows = [
      pr({ domain: "cnet.com", publishedAt: `${day(0)}T09:00:00Z` }),
      trend("best tv 2026", [10, 20, 30]),
      ecom({ asin: "A1", bsr: [900, 800, 700, 600] }),
    ];
    const r = runX1(rows);
    const d3 = r.findings.find((f) => f.title.startsWith("诊断③"))!;

    // The honest outcome: M6 refused, so rule ③ cannot converge — and it says so
    // rather than correlating 3 points.
    expect(d3.title).toContain("数据不足");
  });
});
