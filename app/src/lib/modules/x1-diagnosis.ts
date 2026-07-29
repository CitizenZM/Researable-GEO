import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * X1 · 跨模块诊断引擎.
 *
 * Three convergence rules over other modules' metrics, plus a merged source-gap
 * list. Every rule states explicitly which modules were missing, so a diagnosis
 * built on partial data is never presented as if it were complete.
 */

function num(m: MetricDraft | undefined): number | null {
  const v = m?.value;
  return typeof v === "number" ? v : null;
}

function findMetric(
  modules: Map<string, ModuleResult>,
  moduleId: string,
  key: string,
  dimMatch?: (d: Record<string, string>) => boolean,
): MetricDraft | undefined {
  const mod = modules.get(moduleId);
  if (!mod) return undefined;
  return mod.metrics.find(
    (m) => m.key === key && (!dimMatch || dimMatch(m.dims ?? {})),
  );
}

export class X1DiagnosisModule implements AnalysisModule {
  readonly id = "x1";
  readonly name = "跨模块诊断引擎";
  readonly requires = ["m1", "m2", "m3"];

  analyze(ctx: RunContext): ModuleResult {
    const mods = ctx.upstream;
    const findings: FindingDraft[] = [];
    const metrics: MetricDraft[] = [];
    const missing: string[] = [];

    const m1 = mods.get("m1");
    const confidence: ConfidenceLabel =
      (m1?.data?.confidence as ConfidenceLabel | undefined) ?? "estimated";

    // ---- 规则① 覆盖 vs 排位 ----
    const mentionRate = num(
      findMetric(mods, "m1", "ai_mention_rate", (d) => d.scope === "all_engines"),
    );
    const rank = num(findMetric(mods, "m1", "avg_rank", (d) => d.scope === "all_engines"));

    if (mentionRate == null) {
      missing.push("M1 (AI 可见度)");
    } else {
      const lowCoverage = mentionRate < 0.5;
      const poorRank = rank != null && rank > 3;
      findings.push({
        moduleId: this.id,
        title: "诊断① 覆盖 vs 排位",
        statement: lowCoverage
          ? `主矛盾在覆盖: 提及率 ${Math.round(mentionRate * 100)}%${rank != null ? `, 位次 ${rank.toFixed(1)}` : ""}. 先扩大被纳入候选集的面, 再谈排位.`
          : poorRank
            ? `主矛盾在排位: 提及率 ${Math.round(mentionRate * 100)}% 已健康, 但位次 ${rank!.toFixed(1)} 偏后. 需要权威背书而非更多曝光.`
            : `覆盖与排位均健康 (${Math.round(mentionRate * 100)}%, 位次 ${rank != null ? rank.toFixed(1) : "—"}). 转入守势与竞品监控.`,
        confidenceLabel: confidence,
        severity: lowCoverage || poorRank ? "warn" : "info",
        evidence: [{ ai_mention_rate: mentionRate, avg_rank: rank }],
      });
    }

    // ---- 规则② SEO ∩ GEO ----
    const categoryLayer = num(
      findMetric(
        mods,
        "m1",
        "funnel_layer_appearance",
        (d) => d.funnel_layer === "category_discovery",
      ),
    );
    const m12 = mods.get("m12");
    const seoRanked = num(findMetric(mods, "m12", "category_keyword_ranked"));

    if (!m12 || m12.notCollected) {
      missing.push("M12 (SEO 关键词战场)");
      findings.push({
        moduleId: this.id,
        title: "诊断② SEO ∩ GEO — 数据不足",
        statement:
          categoryLayer != null
            ? `品类发现层 AI 出现率 ${Math.round(categoryLayer * 100)}%, 但 SEO 关键词数据未采集, 无法判断品类需求是在搜索侧还是 AI 侧丢失. 需补 M12 才能收敛.`
            : "M1 品类层与 M12 SEO 数据均不可用, 本诊断不成立.",
        confidenceLabel: "estimated",
        severity: "warn",
      });
    } else if (categoryLayer != null && seoRanked != null) {
      const bothWeak = categoryLayer < 0.3 && seoRanked < 0.3;
      findings.push({
        moduleId: this.id,
        title: "诊断② SEO ∩ GEO",
        statement: bothWeak
          ? `品类发现层在 AI (${Math.round(categoryLayer * 100)}%) 与搜索 (${Math.round(seoRanked * 100)}%) 双侧同时缺席 — 属"占品牌名丢品类需求", 双引擎内容是同一份投入的两次回报.`
          : `品类层 AI ${Math.round(categoryLayer * 100)}% / SEO ${Math.round(seoRanked * 100)}%, 两侧表现不一致, 应优先补弱侧.`,
        confidenceLabel: confidence,
        severity: bothWeak ? "critical" : "warn",
      });
    }

    // ---- 规则③ 闭环 (M6 归因 × M8 战役) ----
    const peakR = num(findMetric(mods, "m6", "lag_corr_peak"));
    const bsr = num(findMetric(mods, "m8", "bsr_delta"));
    const threshold = ctx.integrity.causationThreshold;

    if (peakR == null || bsr == null) {
      missing.push("M6 (滞后归因) / M8 (战役闭环)");
      findings.push({
        moduleId: this.id,
        title: "诊断③ 闭环 — 数据不足",
        statement:
          "缺少时间序列 (发稿量 / 搜索热度 / BSR), 无法验证投放是否形成闭环. 周期监控第 2 轮起可积累真序列.",
        confidenceLabel: "estimated",
        severity: "info",
      });
    } else {
      const strong = Math.abs(peakR) >= threshold;
      findings.push({
        moduleId: this.id,
        title: "诊断③ 投放闭环",
        statement: strong
          ? `发稿与下游指标的滞后相关达 r=${peakR.toFixed(2)}, BSR 变化 ${(bsr * 100).toFixed(1)}% — 投放到转化的链路存在.`
          : `滞后相关 r=${peakR.toFixed(2)} 未达阈值, 只能描述同步性, 不能断因.`,
        confidenceLabel: confidence,
        severity: strong ? "info" : "warn",
        // The validator rewrites causal verbs below threshold.
        correlationR: peakR,
      });
    }

    // ---- 诊断收敛点: merged source gap ----
    const gapScores = new Map<string, number>();
    for (const [, mod] of mods) {
      for (const m of mod.metrics) {
        if (m.key !== "source_gap_score") continue;
        const domain = m.dims?.domain;
        if (!domain || typeof m.value !== "number") continue;
        gapScores.set(domain, (gapScores.get(domain) ?? 0) + m.value);
      }
    }
    // A zero score means the brand is already present on that domain — it is
    // cited, but it is not a gap. Including it would generate a prescription to
    // "establish presence" somewhere presence already exists.
    const convergence = [...gapScores.entries()]
      .map(([domain, score]) => ({ domain, score }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 15);

    for (const c of convergence) {
      metrics.push({
        moduleId: this.id,
        key: "convergent_source_gap",
        dims: { domain: c.domain },
        value: c.score,
        confidenceLabel: confidence,
        sourceRefs: m1?.metrics.find((m) => m.dims?.domain === c.domain)?.sourceRefs ?? [],
      });
    }

    if (convergence.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "诊断收敛点",
        statement: `跨模块合并后, ${convergence
          .slice(0, 5)
          .map((c) => c.domain)
          .join("、")} 是 AI 与搜索共同信任、而本品缺席的信源. 这几个域名是最高杠杆的落点.`,
        confidenceLabel: confidence,
        severity: "warn",
        evidence: convergence,
      });
    }

    if (missing.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "诊断覆盖面说明",
        statement: `以下模块数据缺失, 上述诊断的影响面相应收窄: ${[...new Set(missing)].join("、")}.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "DiagnosisCard", title: "三条收敛诊断", dataKey: "diagnoses" },
        { component: "DataTable", title: "诊断收敛点", dataKey: "convergence" },
      ],
      suggestions: convergence.slice(0, 8).map((c) => ({
        action: `在 ${c.domain} 建立内容存在 (跨模块收敛的最高杠杆信源)`,
        targetSurface: c.domain,
        sourceModule: this.id,
        // Scale by the gap rather than adding a flat constant — a constant
        // makes every convergent domain look equally urgent, which discards
        // the ranking the gap score exists to express.
        priority: Math.round(c.score * 5),
        dualEngine: true,
        evidence: `convergent_source_gap=${c.score}`,
      })),
      data: {
        confidence,
        qualifier: "规则内置",
        diagnoses: findings
          .filter((f) => f.title.startsWith("诊断"))
          .map((f) => ({
            title: f.title,
            body: f.statement,
            tone: f.severity === "critical" ? "warn" : f.severity === "warn" ? "warn" : "ok",
          })),
        convergence,
        missingModules: [...new Set(missing)],
      },
    };
  }
}
