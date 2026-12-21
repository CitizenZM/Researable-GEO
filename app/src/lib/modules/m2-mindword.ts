import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { toAnnotations } from "./m1-geo";
import { aiMentionRate, avgRank, officialCiteRate, top3Coverage, mindwordState } from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel, MindwordState } from "@/lib/config/schema";

/**
 * M2 · 心智词覆盖分层.
 *
 * Aggregates M1's per-answer detail by mindword class and classifies each into
 * 承接 / 局部 / 部分 / 零. A zero-coverage class in a generic-demand or
 * purchase-intent layer is the highest-value gap in the whole report.
 */
export class M2MindwordModule implements AnalysisModule {
  readonly id = "m2";
  readonly name = "心智词覆盖分层";
  readonly requires = ["m1"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const aiRecords = ctx.rawRecords.filter((r) => r.sourceType === "ai_answer");
    if (aiRecords.length === 0) {
      return notCollected(this.id, "缺少 AI 回答数据, 无法做心智词聚合");
    }

    const { rows } = toAnnotations(aiRecords);
    const m1 = ctx.upstream.get("m1");
    const confidence: ConfidenceLabel =
      (m1?.data?.confidence as ConfidenceLabel | undefined) ?? "estimated";

    // Map question id → mindword class declared in config.
    const classOf = new Map<string, string>();
    for (const q of config.question_set) {
      if (q.mindword_class) classOf.set(q.id, q.mindword_class);
    }

    const states = config.mindword_taxonomy.map((mw) => {
      const mwRows = rows.filter((r) => classOf.get(r.questionId) === mw.name);
      const rate = aiMentionRate(mwRows);
      const state = mindwordState(rate);
      return {
        name: mw.name,
        intentType: mw.intent_type,
        funnelLayer: mw.funnel_layer,
        questionCount: mwRows.length,
        mentionRate: rate,
        avgRank: avgRank(mwRows),
        top3Coverage: top3Coverage(mwRows),
        officialCiteRate: officialCiteRate(mwRows),
        state,
        refs: mwRows.map((r) => r.rawRecordId!).filter(Boolean),
      };
    });

    const metrics: MetricDraft[] = [];
    for (const s of states) {
      const covered = s.questionCount > 0;
      metrics.push({
        moduleId: this.id,
        key: "mindword_mention_rate",
        dims: { mindword: s.name, funnel_layer: s.funnelLayer, intent_type: s.intentType },
        value: s.mentionRate,
        confidenceLabel: confidence,
        sourceRefs: s.refs,
        notCollected: !covered,
        notCollectedReason: covered ? undefined : "该心智词没有任何问题映射, 未被提问",
      });
    }

    const measured = states.filter((s) => s.state != null);
    const zero = measured.filter((s) => s.state === "零");
    const full = measured.filter((s) => s.state === "承接");

    metrics.push({
      moduleId: this.id,
      key: "mindword_zero_count",
      dims: { scope: "all" },
      value: zero.length,
      confidenceLabel: confidence,
      sourceRefs: rows.map((r) => r.rawRecordId!).filter(Boolean),
    });

    const findings: FindingDraft[] = [];
    if (measured.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "心智词覆盖概况",
        statement: `${measured.length} 个已提问心智词中, ${full.length} 类完全承接, ${zero.length} 类零提及.`,
        confidenceLabel: confidence,
        severity: zero.length > measured.length / 2 ? "critical" : zero.length > 0 ? "warn" : "info",
        evidence: measured.map((s) => ({ name: s.name, state: s.state, rate: s.mentionRate })),
      });
    }

    // 零提及 + 泛需求/购买意图 ⇒ highest priority backfill.
    const priorityZero = zero.filter(
      (s) =>
        s.intentType === "generic" ||
        s.funnelLayer === "purchase" ||
        s.funnelLayer === "category_discovery",
    );
    if (priorityZero.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "关键心智断层",
        statement: `${priorityZero.map((s) => s.name).join("、")} 属泛需求/购买意图心智但完全零提及 — 这些是买家最接近下单时问的问题, 优先补.`,
        confidenceLabel: confidence,
        severity: "critical",
        evidence: priorityZero.map((s) => ({ name: s.name, layer: s.funnelLayer })),
      });
    }

    const suggestions = priorityZero.map((s, i) => ({
      action: `补建「${s.name}」心智内容 (${s.funnelLayer} 层零提及)`,
      targetSurface: s.name,
      sourceModule: this.id,
      priority: 100 - i,
      dualEngine: true,
      evidence: `mindword_state=零, intent=${s.intentType}, layer=${s.funnelLayer}`,
    }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "DataTable", title: "15 类心智词状态", dataKey: "states" },
        { component: "BarChart", title: "心智词提及率", dataKey: "chart" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${measured.length}类已提问`,
        states: states.map((s) => ({
          name: s.name,
          intentType: s.intentType,
          funnelLayer: s.funnelLayer,
          state: s.state ?? "未采集",
          mentionRate: s.mentionRate == null ? null : Math.round(s.mentionRate * 100),
          questionCount: s.questionCount,
        })),
        chart: measured.map((s) => ({
          label: s.name,
          value: Math.round((s.mentionRate ?? 0) * 100),
          state: s.state as MindwordState,
        })),
        summary: { total: measured.length, full: full.length, zero: zero.length },
      },
    };
  }
}
