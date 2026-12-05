import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { laggedPearson } from "./metrics";
import type { PrPayload } from "./m5-pr";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M6 · 滞后相关归因 (03_Data_Workflow §4).
 *
 * Scans lag 0..14 for the correlation between 发稿量 (7 日滚动) and downstream
 * search heat, and reports the peak. The honest half of this module matters more
 * than the arithmetic: below `causation_r_threshold` the IntegrityValidator
 * rewrites causal verbs, and a series too short to mean anything returns
 * 未采集 instead of a correlation over a handful of points.
 */

/** One search-interest series as it arrives from a `trend` collector. */
export interface TrendPayload {
  term: string;
  series: { date: string; value: number }[];
}

/**
 * Minimum aligned points before a lag scan is allowed to speak.
 *
 * `laggedPearson` will happily return an r from 3 points; at that size a single
 * observation moves r by ~0.5 and the "peak lag" is noise. Round 1 of a run has
 * no history by design (03_Data_Workflow §5), so refusing here is the expected
 * path, not a failure.
 */
export const MIN_SERIES_POINTS = 10;

/**
 * Rolling-window mean, left-padded so index i stays aligned to day i.
 *
 * NOTE on interpreting the recovered lag: this is a *causal* (backward-looking)
 * window, as the spec's "发稿量7日滚动" requires. It therefore delays the
 * driver's own peak by roughly window/2 days, which pulls the argmax lag a few
 * days EARLIER than the true transmission delay. The peak lag is a window
 * indicator, not a precise day count — findings phrase it as "约 N 天".
 */
export function rollingMean(series: number[], window: number): number[] {
  return series.map((_, i) => {
    const from = Math.max(0, i - window + 1);
    const slice = series.slice(from, i + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });
}

function toDayKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/** Every UTC day from `from` to `to` inclusive — gaps must exist as zeros. */
function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(to);
  for (let t = Date.parse(from); t <= end; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export class M6AttributionModule implements AnalysisModule {
  readonly id = "m6";
  readonly name = "滞后相关归因";
  readonly requires = ["pr", "trend"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const prRecords = ctx.rawRecords.filter((r) => r.sourceType === "pr");
    const trendRecords = ctx.rawRecords.filter((r) => r.sourceType === "trend");

    if (prRecords.length === 0) {
      return notCollected(this.id, "未采集 PR 投放记录, 归因缺少驱动序列 (发稿量)");
    }
    if (trendRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集搜索热度 (trend) 序列, 归因缺少下游序列 — 无法做滞后相关",
      );
    }

    // ---- Driver: brand 发稿量 by day ----
    const brandPr = prRecords
      .map((r) => ({ rawId: r.id, p: r.payload as PrPayload }))
      .filter((x) => (x.p.brandScope ?? config.brand.name) === config.brand.name);

    const prByDay = new Map<string, number>();
    const prRefs: string[] = [];
    for (const { rawId, p } of brandPr) {
      if (!p.publishedAt) continue; // undated articles cannot enter a time series
      const day = toDayKey(p.publishedAt);
      if (!day) continue;
      prByDay.set(day, (prByDay.get(day) ?? 0) + 1);
      prRefs.push(rawId);
    }

    if (prByDay.size === 0) {
      return notCollected(
        this.id,
        "PR 记录缺 publishedAt, 无法构建日级发稿序列 — 真实时间序列需周期监控第 2 轮起积累",
      );
    }

    // ---- Outcome: aggregate search interest across tracked terms ----
    const trendByDay = new Map<string, number>();
    const trendRefs: string[] = [];
    const trackedTerms: string[] = [];
    for (const r of trendRecords) {
      const p = r.payload as TrendPayload;
      if (!Array.isArray(p.series)) continue;
      trackedTerms.push(p.term);
      trendRefs.push(r.id);
      for (const pt of p.series) {
        const day = toDayKey(pt.date);
        if (!day || typeof pt.value !== "number") continue;
        trendByDay.set(day, (trendByDay.get(day) ?? 0) + pt.value);
      }
    }

    if (trendByDay.size === 0) {
      return notCollected(this.id, "trend 记录不含可解析的日级数据点, 归因无下游序列");
    }

    // ---- Align on the overlapping window ----
    // Only the intersection is analysable: outside it one of the two series is
    // absent, and treating absence as zero would fabricate the very co-movement
    // the module is trying to test.
    const prDays = [...prByDay.keys()].sort();
    const trendDays = [...trendByDay.keys()].sort();
    const from = prDays[0] > trendDays[0] ? prDays[0] : trendDays[0];
    const to = prDays[prDays.length - 1] < trendDays[trendDays.length - 1]
      ? prDays[prDays.length - 1]
      : trendDays[trendDays.length - 1];

    const days = from <= to ? dayRange(from, to).filter((d) => trendByDay.has(d)) : [];

    if (days.length < MIN_SERIES_POINTS) {
      return notCollected(
        this.id,
        `发稿序列与搜索序列的重叠窗口仅 ${days.length} 个日点 (需 ≥${MIN_SERIES_POINTS}). 从 ${days.length} 个点算出的相关系数不具统计意义 — 真实时间序列需周期监控第 2 轮起积累, 本轮不给相关结论.`,
      );
    }

    // Within the overlap a day with no article genuinely had zero articles, so
    // zero-filling the driver here is a measurement, not a default.
    const prSeries = days.map((d) => prByDay.get(d) ?? 0);
    const trendSeries = days.map((d) => trendByDay.get(d) ?? 0);
    const driver = rollingMean(prSeries, 7);

    const peak = laggedPearson(driver, trendSeries, 14);

    if (!peak) {
      return notCollected(
        this.id,
        "滞后扫描无有效相关点 (序列方差为 0 或对齐后过短), 归因不成立",
      );
    }

    const confidence: ConfidenceLabel = "measured";
    const allRefs = [...new Set([...prRefs, ...trendRefs])];
    const threshold = ctx.integrity.causationThreshold;
    const strong = Math.abs(peak.r) >= threshold;

    const metrics: MetricDraft[] = [
      {
        moduleId: this.id,
        // X1 rule ③ looks for exactly this key — do not rename.
        key: "lag_corr_peak",
        dims: { pair: "pr_to_search", window: "7d_rolling" },
        value: peak.r,
        confidenceLabel: confidence,
        sourceRefs: allRefs,
      },
      {
        moduleId: this.id,
        key: "lag_corr_peak_lag",
        dims: { pair: "pr_to_search", window: "7d_rolling" },
        value: peak.lag,
        confidenceLabel: confidence,
        sourceRefs: allRefs,
      },
      {
        moduleId: this.id,
        key: "lag_corr_series",
        dims: { pair: "pr_to_search", window: "7d_rolling" },
        valueJson: peak.series,
        confidenceLabel: confidence,
        sourceRefs: allRefs,
      },
      {
        moduleId: this.id,
        key: "series_length",
        dims: { pair: "pr_to_search" },
        value: days.length,
        confidenceLabel: confidence,
        sourceRefs: allRefs,
      },
    ];

    const findings: FindingDraft[] = [];

    // The statement is written with a causal verb on purpose. When |r| is below
    // the configured threshold, IntegrityValidator.validateFinding rewrites 导致
    // → 与…同步 and appends the 相关·非因果 note — the softening is observable
    // in the rendered text rather than buried in a flag.
    findings.push({
      moduleId: this.id,
      title: strong ? `发稿→搜索: 峰值滞后 ${peak.lag} 天` : `发稿→搜索: 相关性弱 (r=${peak.r.toFixed(2)})`,
      statement: `在 ${days.length} 个对齐日点上扫描 lag 0–14, 发稿量 (7 日滚动) 与搜索热度的相关在 lag=${peak.lag} 天达到峰值 r=${peak.r.toFixed(2)}. 按此读数, 发稿导致搜索热度上升的传导窗口约为 ${peak.lag} 天.`,
      confidenceLabel: confidence,
      severity: strong ? "info" : "warn",
      // Point 3 hook: below threshold this rewrites the causal verb above.
      correlationR: peak.r,
      evidence: [{ peakLag: peak.lag, peakR: peak.r, seriesLength: days.length, terms: trackedTerms }],
    });

    // A short-but-passing series still deserves a caveat about its width.
    if (days.length < 30) {
      findings.push({
        moduleId: this.id,
        title: "序列偏短",
        statement: `对齐窗口 ${days.length} 天, 不足一个完整月度周期. lag 峰值可能受单次投放主导, 建议在 ≥60 天序列上复核.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    const suggestions = strong
      ? [
          {
            action: `按 ${peak.lag} 天传导窗口排投放节奏: 目标转化日前 ${peak.lag} 天集中发稿`,
            sourceModule: this.id,
            priority: Math.round(Math.abs(peak.r) * 10),
            dualEngine: false,
            evidence: `lag_corr_peak r=${peak.r.toFixed(2)} @ lag=${peak.lag}`,
          },
        ]
      : [
          {
            action: `滞后相关未达阈值 (|r|=${Math.abs(peak.r).toFixed(2)} < ${threshold}) — 先延长序列再据此排期, 勿按当前 lag 定节奏`,
            sourceModule: this.id,
            priority: 2,
            dualEngine: false,
            evidence: `lag_corr_peak r=${peak.r.toFixed(2)}`,
          },
        ];

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "BarChart", title: "滞后扫描 (lag 0–14)", dataKey: "lagChart" },
        { component: "LineChart", title: "发稿量 vs 搜索热度", dataKey: "dualSeries" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${days.length}日点·lag0-14·7日滚动`,
        kpis: [
          {
            label: "峰值滞后",
            value: `${peak.lag} 天`,
            sub: "发稿 → 搜索",
            accent: "br",
          },
          {
            label: "峰值相关 r",
            value: peak.r.toFixed(2),
            sub: strong ? `≥ 阈值 ${threshold}` : `< 阈值 ${threshold} · 仅描述同步`,
            accent: strong ? "gr" : "rd",
          },
          {
            label: "对齐日点",
            value: String(days.length),
            sub: `${from} → ${to}`,
            accent: "bl",
          },
          {
            label: "跟踪词",
            value: String(trackedTerms.length),
            sub: trackedTerms.slice(0, 2).join(", ") || "—",
            accent: "gr",
          },
        ],
        lagChart: peak.series.map((s) => ({
          label: `lag${s.lag}`,
          value: Number(s.r.toFixed(3)),
          highlight: s.lag === peak.lag,
        })),
        peakLag: peak.lag,
        peakR: peak.r,
        seriesLength: days.length,
        dualSeries: days.map((d, i) => ({
          date: d,
          prVolume: prSeries[i],
          prRolling: Number(driver[i].toFixed(2)),
          searchHeat: trendSeries[i],
        })),
        trackedTerms,
      },
    };
  }
}
