import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { bsrDelta, pearson } from "./metrics";
import type { TrendPayload } from "./m6-attribution";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M8 · 竞品对打战役 (03_Data_Workflow §4).
 *
 * Puts search heat next to BSR movement per 主体 and asks whether the loop
 * closed: did interest rise AND did rank improve. The verdict is deliberately
 * phrased as co-movement — two series moving together over one window is not
 * evidence that one moved the other, and the module says so in the finding
 * rather than leaving the reader to infer it.
 */

/** One marketplace product's BSR history as it arrives from an `ecom` collector. */
export interface EcomPayload {
  asin: string;
  brandScope: string;
  sku?: string;
  bsrSeries: { date: string; bsr: number }[];
}

/** Enough points that first-vs-last is a trend rather than two coin flips. */
export const MIN_BSR_POINTS = 4;

function toDayKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/** Mean of a numeric slice, or null when empty — never 0-as-a-default. */
function mean(xs: number[]): number | null {
  return xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length;
}

export class M8CampaignModule implements AnalysisModule {
  readonly id = "m8";
  readonly name = "竞品对打战役";
  readonly requires = ["trend", "ecom"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const trendRecords = ctx.rawRecords.filter((r) => r.sourceType === "trend");
    const ecomRecords = ctx.rawRecords.filter((r) => r.sourceType === "ecom");

    if (trendRecords.length === 0) {
      return notCollected(this.id, "未采集搜索热度 (trend) 序列, 战役搜索侧不可评估");
    }
    if (ecomRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集电商 BSR (ecom) 序列, 战役转化侧不可评估 — 闭环判定需要搜索与榜位两条腿",
      );
    }

    const confidence: ConfidenceLabel = "measured";

    // ---- Search side: per-term series, plus a per-scope aggregate ----
    const searchSeries: { term: string; date: string; value: number }[] = [];
    const trendRefsByTerm = new Map<string, string[]>();
    for (const r of trendRecords) {
      const p = r.payload as TrendPayload;
      if (!Array.isArray(p.series)) continue;
      trendRefsByTerm.set(p.term, [...(trendRefsByTerm.get(p.term) ?? []), r.id]);
      for (const pt of p.series) {
        const day = toDayKey(pt.date);
        if (!day || typeof pt.value !== "number") continue;
        searchSeries.push({ term: p.term, date: day, value: pt.value });
      }
    }

    if (searchSeries.length === 0) {
      return notCollected(this.id, "trend 记录不含可解析日级数据点, 战役搜索侧无序列");
    }

    // Aggregate search heat across all tracked terms — the demo config tracks
    // category terms, which are the shared battlefield rather than any one
    // brand's own-name demand.
    const heatByDay = new Map<string, number>();
    for (const s of searchSeries) heatByDay.set(s.date, (heatByDay.get(s.date) ?? 0) + s.value);
    const heatDays = [...heatByDay.keys()].sort();
    const heatValues = heatDays.map((d) => heatByDay.get(d)!);

    // 搜索热度提升 = 后半段均值 / 前半段均值. A ratio (not a delta) so it is
    // comparable across terms with different index scales.
    const half = Math.floor(heatValues.length / 2);
    const firstHalf = mean(heatValues.slice(0, half));
    const secondHalf = mean(heatValues.slice(half));
    const searchLift =
      firstHalf == null || secondHalf == null || firstHalf === 0 ? null : secondHalf / firstHalf;

    const allTrendRefs = [...new Set([...trendRefsByTerm.values()].flat())];

    const metrics: MetricDraft[] = [];

    metrics.push({
      moduleId: this.id,
      key: "search_peak_ratio",
      dims: { scope: "all_tracked_terms" },
      // 峰值 / 中位, i.e. how spiky the window was — a flat window cannot have
      // hosted a campaign, no matter what BSR did.
      value: (() => {
        if (heatValues.length < MIN_BSR_POINTS) return null;
        const sorted = [...heatValues].sort((a, b) => a - b);
        const median = sorted[Math.floor(sorted.length / 2)];
        return median === 0 ? null : Math.max(...heatValues) / median;
      })(),
      confidenceLabel: confidence,
      sourceRefs: allTrendRefs,
      notCollected: heatValues.length < MIN_BSR_POINTS,
      notCollectedReason:
        heatValues.length < MIN_BSR_POINTS
          ? `搜索序列仅 ${heatValues.length} 点, 峰值比不可靠`
          : undefined,
    });

    // ---- BSR side, per 主体 ----
    const byScope = new Map<string, { refs: string[]; points: { date: string; bsr: number }[]; asins: Set<string> }>();
    for (const r of ecomRecords) {
      const p = r.payload as EcomPayload;
      const scope = p.brandScope ?? config.brand.name;
      const entry =
        byScope.get(scope) ?? { refs: [], points: [], asins: new Set<string>() };
      entry.refs.push(r.id);
      if (p.asin) entry.asins.add(p.asin);
      for (const pt of p.bsrSeries ?? []) {
        const day = toDayKey(pt.date);
        if (!day || typeof pt.bsr !== "number") continue;
        entry.points.push({ date: day, bsr: pt.bsr });
      }
      byScope.set(scope, entry);
    }

    const bsrOut: { brandScope: string; date: string; bsr: number }[] = [];
    const closure: {
      brandScope: string;
      bsrDelta: number | null;
      searchLift: number | null;
      closed: boolean;
      correlationR: number | null;
      points: number;
    }[] = [];

    for (const [scope, entry] of byScope) {
      // Average across ASINs on the same day: one 主体 may have several SKUs on
      // the chart, and their ranks are on the same scale.
      const dayMap = new Map<string, number[]>();
      for (const pt of entry.points) {
        dayMap.set(pt.date, [...(dayMap.get(pt.date) ?? []), pt.bsr]);
      }
      const days = [...dayMap.keys()].sort();
      const values = days.map((d) => mean(dayMap.get(d)!)!);
      for (const [i, d] of days.entries()) bsrOut.push({ brandScope: scope, date: d, bsr: values[i] });

      const enough = values.length >= MIN_BSR_POINTS;
      // Compare window edges rather than raw first/last points so one noisy day
      // cannot decide the verdict.
      const edge = Math.max(1, Math.floor(values.length / 4));
      const oldBsr = enough ? mean(values.slice(0, edge)) : null;
      const newBsr = enough ? mean(values.slice(-edge)) : null;
      const delta = bsrDelta(oldBsr, newBsr);

      metrics.push({
        moduleId: this.id,
        key: "bsr_delta",
        dims: { brand_scope: scope },
        // Sign convention: (旧 − 新)/旧, so a FALLING BSR (better rank) is a
        // POSITIVE delta = improvement.
        value: delta,
        confidenceLabel: confidence,
        sourceRefs: entry.refs,
        notCollected: delta == null,
        notCollectedReason:
          delta == null
            ? `${scope} BSR 序列仅 ${values.length} 点 (需 ≥${MIN_BSR_POINTS}), 变化幅度不可计算`
            : undefined,
      });

      // Same-day correlation between search heat and BSR, where both exist.
      // Negative r is the shape we expect if the loop works (heat up, BSR
      // number down); we report r itself and let the validator police wording.
      const paired = days
        .map((d, i) => ({ heat: heatByDay.get(d), bsr: values[i] }))
        .filter((x): x is { heat: number; bsr: number } => typeof x.heat === "number");
      const r =
        paired.length >= MIN_BSR_POINTS
          ? pearson(paired.map((x) => x.heat), paired.map((x) => x.bsr))
          : null;

      metrics.push({
        moduleId: this.id,
        key: "search_bsr_corr",
        dims: { brand_scope: scope },
        value: r,
        confidenceLabel: confidence,
        sourceRefs: [...entry.refs, ...allTrendRefs],
        notCollected: r == null,
        notCollectedReason:
          r == null ? `${scope} 搜索与 BSR 的同日重叠不足 ${MIN_BSR_POINTS} 点` : undefined,
      });

      closure.push({
        brandScope: scope,
        bsrDelta: delta,
        searchLift,
        // 闭环 = 搜索热度上行 且 榜位改善. Both legs required; either alone is
        // a half-story (heat with no rank move = attention that did not convert).
        closed: searchLift != null && searchLift > 1.05 && delta != null && delta > 0,
        correlationR: r,
        points: values.length,
      });
    }

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const brandClosure = closure.find((c) => c.brandScope === config.brand.name);
    const threshold = ctx.integrity.causationThreshold;

    if (brandClosure) {
      const { closed, bsrDelta: d, correlationR } = brandClosure;
      const liftTxt = searchLift == null ? "未采集" : `${searchLift.toFixed(2)}×`;
      const deltaTxt = d == null ? "未采集" : `${(d * 100).toFixed(1)}%`;

      findings.push({
        moduleId: this.id,
        title: closed
          ? "战役闭环成立 (同步上行)"
          : d == null || searchLift == null
            ? "战役闭环不可判定"
            : "战役闭环未成立",
        statement:
          d == null || searchLift == null
            ? `搜索侧提升 ${liftTxt}, BSR 变化 ${deltaTxt} — 两条腿中至少一条数据不足, 闭环判定不成立. 缺的那一条不能用 0 代替.`
            : closed
              ? `窗口内搜索热度上行至 ${liftTxt}, 同期 BSR 改善 ${deltaTxt} (数值下降 = 榜位上升). 两条腿同向, 属闭环形态. 注意: 同向变动只是共变, 不构成"投放驱动了销量"的证明 — 同一窗口内的季节性、竞品缺货、站内广告都会产生同样的形状.`
              : `搜索热度 ${liftTxt}, BSR 变化 ${deltaTxt}. 两条腿未同向 — ${
                  searchLift > 1.05
                    ? "热度起来了但榜位没跟上, 缺口在转化端 (页面、价格、评价、可得性) 而非曝光端."
                    : "榜位变化不是搜索热度带来的, 需另找解释 (站内流量、促销、竞品波动)."
                }`,
        confidenceLabel: confidence,
        severity: closed ? "info" : d == null || searchLift == null ? "warn" : "warn",
        // Where a correlation exists, hand it to the validator so any causal
        // verb above is softened when the coefficient does not support it.
        correlationR: correlationR ?? undefined,
        evidence: [{ searchLift, bsrDelta: d, correlationR, points: brandClosure.points }],
      });

      if (correlationR != null && Math.abs(correlationR) < threshold) {
        findings.push({
          moduleId: this.id,
          title: "搜索–BSR 相关未达阈值",
          statement: `同日相关 r=${correlationR.toFixed(2)}, |r| < ${threshold}. 本轮只能陈述两条曲线的同期形态, 不能把任一方向的因果写进结论.`,
          confidenceLabel: "estimated",
          severity: "info",
          correlationR,
        });
      }
    }

    // Competitor-side downturns are the openings worth spending into.
    for (const c of closure.filter((x) => x.brandScope !== config.brand.name)) {
      if (c.bsrDelta == null) continue;
      if (c.bsrDelta < -0.1) {
        findings.push({
          moduleId: this.id,
          title: `${c.brandScope} 榜位下行 ${Math.abs(c.bsrDelta * 100).toFixed(0)}%`,
          statement: `${c.brandScope} 的 BSR 在窗口内恶化 ${Math.abs(c.bsrDelta * 100).toFixed(0)}%. 竞品下行窗是集中发稿与比价内容的低成本切入点.`,
          confidenceLabel: confidence,
          severity: "info",
          evidence: [{ brandScope: c.brandScope, bsrDelta: c.bsrDelta }],
        });
      }
    }

    const shortSeries = closure.filter((c) => c.points < MIN_BSR_POINTS);
    if (shortSeries.length > 0) {
      findings.push({
        moduleId: this.id,
        title: `${shortSeries.length} 个主体 BSR 序列过短`,
        statement: `${shortSeries
          .map((c) => `${c.brandScope} (${c.points} 点)`)
          .join("、")} 的 BSR 序列不足 ${MIN_BSR_POINTS} 点, 已标为未采集而非按快照当趋势. 首轮 BSR 只有快照, 序列自第 2 轮起累积.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    const suggestions = closure
      .filter((c) => c.brandScope !== config.brand.name && c.bsrDelta != null && c.bsrDelta < -0.1)
      .map((c) => ({
        action: `借 ${c.brandScope} 榜位下行窗集中发稿与对位比价内容`,
        targetSurface: c.brandScope,
        sourceModule: this.id,
        priority: Math.round(Math.abs(c.bsrDelta!) * 20),
        dualEngine: true,
        evidence: `bsr_delta=${c.bsrDelta!.toFixed(3)}`,
      }));

    if (brandClosure && brandClosure.searchLift != null && brandClosure.searchLift > 1.05 && (brandClosure.bsrDelta ?? 0) <= 0) {
      suggestions.push({
        action: "热度已起但榜位未动 — 优先修转化端 (主图/A+/评价/到货), 而非追加曝光",
        targetSurface: config.brand.name,
        sourceModule: this.id,
        priority: 8,
        dualEngine: false,
        evidence: `searchLift=${brandClosure.searchLift.toFixed(2)}, bsrDelta=${brandClosure.bsrDelta ?? "未采集"}`,
      });
    }

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "LineChart", title: "搜索热度", dataKey: "searchChart" },
        {
          component: "LineChart",
          title: "BSR (对数 · 倒置轴, 越低越好)",
          dataKey: "bsrChart",
          // BSR spans orders of magnitude and improves downward; a linear
          // ascending axis renders improvement as a decline.
          props: { scale: "log", reversed: true, invertGood: true },
        },
        { component: "DataTable", title: "闭环判定", dataKey: "closure" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${heatDays.length}日搜索·${byScope.size}主体BSR`,
        kpis: [
          {
            label: "品类搜索热度提升",
            value: searchLift == null ? "未采集" : `${searchLift.toFixed(2)}×`,
            // Says whose demand this is: the tracked terms are category-level,
            // so this is the shared battlefield, not the brand's own lift.
            sub: "品类词后半段 / 前半段",
            accent: "br",
          },
          {
            label: "本品 BSR 变化",
            value:
              brandClosure?.bsrDelta == null
                ? "未采集"
                : `${(brandClosure.bsrDelta * 100).toFixed(1)}%`,
            sub: "正 = 榜位改善",
            accent: (brandClosure?.bsrDelta ?? 0) > 0 ? "gr" : "rd",
          },
          {
            label: "闭环判定",
            value: brandClosure?.closed ? "成立" : brandClosure?.bsrDelta == null ? "不可判定" : "未成立",
            sub: "搜索↑ 且 榜位↑",
            accent: brandClosure?.closed ? "gr" : "rd",
          },
          {
            label: "对打主体",
            value: String(byScope.size),
            sub: `${[...byScope.keys()].filter((s) => s !== config.brand.name).length} 个竞品`,
            accent: "bl",
          },
        ],
        searchSeries,
        searchChart: heatDays.map((d) => ({ date: d, value: heatByDay.get(d)! })),
        bsrSeries: bsrOut,
        bsrChart: bsrOut,
        closure,
        searchLift,
      },
    };
  }
}
