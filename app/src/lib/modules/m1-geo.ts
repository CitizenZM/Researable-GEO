import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import {
  type AnswerAnnotation,
  aiMentionRate,
  avgRank,
  top3WhenMentioned,
  top3Coverage,
  officialCiteRate,
  sentimentDist,
  sov,
  geoScore,
  funnelLayerAppearance,
  sourceGap,
  matrixCell,
} from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { RawRecordRow } from "@/lib/db/schema";
import type { ConfidenceLabel } from "@/lib/config/schema";

interface AIAnswerPayload {
  questionId: string;
  questionText: string;
  funnelLayer: string;
  mindwordClass: string | null;
  engine: string;
  engineType: "web_retrieval" | "training_knowledge";
  answerText: string;
  annotation: {
    mentioned: boolean;
    rank: number | null;
    officialCited: boolean;
    sentiment: "pos" | "neu" | "neg" | null;
    brandsRanked: string[];
    citedDomains: string[];
  };
}

/** Lift raw AI-answer records into the annotation shape the metric layer consumes. */
export function toAnnotations(records: RawRecordRow[]): {
  rows: AnswerAnnotation[];
  payloads: Map<string, AIAnswerPayload>;
} {
  const rows: AnswerAnnotation[] = [];
  const payloads = new Map<string, AIAnswerPayload>();

  for (const r of records) {
    if (r.sourceType !== "ai_answer") continue;
    const p = r.payload as AIAnswerPayload;
    if (!p?.annotation) continue;
    payloads.set(r.id, p);
    rows.push({
      questionId: p.questionId,
      engine: p.engine,
      mentioned: p.annotation.mentioned,
      rank: p.annotation.rank,
      officialCited: p.annotation.officialCited,
      sentiment: p.annotation.sentiment,
      brandsRanked: p.annotation.brandsRanked,
      citedDomains: p.annotation.citedDomains,
      valid: true,
      rawRecordId: r.id,
    });
  }

  return { rows, payloads };
}

/**
 * M1 · GEO / AI 可见度.
 *
 * The central output is the 覆盖 vs 排位 diagnosis: is the brand invisible
 * because AI rarely thinks of it, or because it ranks poorly once thought of?
 */
export class M1GeoModule implements AnalysisModule {
  readonly id = "m1";
  readonly name = "GEO / AI 可见度";
  readonly requires = ["ai_answer"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const aiRecords = ctx.rawRecords.filter((r) => r.sourceType === "ai_answer");

    if (aiRecords.length === 0) {
      return notCollected(this.id, "AI 引擎未采集到任何回答, 本模块全部指标不可计算");
    }

    const { rows } = toAnnotations(aiRecords);
    if (rows.length === 0) {
      return notCollected(this.id, "AI 回答已采集但标注为空, 无法计算可见度指标");
    }

    const refs = rows.map((r) => r.rawRecordId!).filter(Boolean);
    const competitorNames = config.competitors.map((c) => c.name);

    // A run is only "measured" if at least one engine actually retrieved from the web.
    const anyRetrieval = aiRecords.some(
      (r) => (r.payload as AIAnswerPayload)?.engineType === "web_retrieval",
    );
    const confidence: ConfidenceLabel = anyRetrieval ? "measured" : "estimated";

    const engines = [...new Set(rows.map((r) => r.engine))];
    const qualifier = `${engines.length}引擎×${config.question_set.length}问`;

    const layerOf = (qid: string) =>
      config.question_set.find((q) => q.id === qid)?.funnel_layer;

    // ---- Core metrics ----
    const mentionRate = aiMentionRate(rows);
    const rank = avgRank(rows);
    const t3wm = top3WhenMentioned(rows);
    const t3cov = top3Coverage(rows);
    const official = officialCiteRate(rows);
    const sentiment = sentimentDist(rows);
    const shareOfVoice = sov(rows, config.brand.name, competitorNames);
    const geo = geoScore(rows, {
      brandName: config.brand.name,
      competitorNames,
      weights: config.weights.geo_score,
    });
    const layerAppearance = funnelLayerAppearance(rows, layerOf);
    const gaps = sourceGap(rows, config.brand.official_domains);

    const dims = { brand: config.brand.name, scope: "all_engines" };
    const metrics: MetricDraft[] = [
      { moduleId: this.id, key: "ai_mention_rate", dims, value: mentionRate, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "avg_rank", dims, value: rank, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "top3_when_mentioned", dims, value: t3wm, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "top3_coverage", dims, value: t3cov, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "official_cite_rate", dims, value: official, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "sov", dims, value: shareOfVoice, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "geo_score", dims, value: geo.total, valueJson: geo, confidenceLabel: confidence, sourceRefs: refs },
      { moduleId: this.id, key: "sentiment_dist", dims, valueJson: sentiment, value: null, confidenceLabel: confidence, sourceRefs: refs },
    ];

    // Per-layer appearance — dims keep each layer separate so they can never be summed.
    for (const [layer, v] of Object.entries(layerAppearance)) {
      metrics.push({
        moduleId: this.id,
        key: "funnel_layer_appearance",
        dims: { ...dims, funnel_layer: layer },
        value: v,
        confidenceLabel: confidence,
        sourceRefs: refs,
      });
    }

    // Per-engine breakdown.
    const perEngine = engines.map((engine) => {
      const er = rows.filter((r) => r.engine === engine);
      const eRefs = er.map((r) => r.rawRecordId!).filter(Boolean);
      const rate = aiMentionRate(er);
      metrics.push({
        moduleId: this.id,
        key: "ai_mention_rate",
        dims: { ...dims, engine, scope: "per_engine" },
        value: rate,
        confidenceLabel: confidence,
        sourceRefs: eRefs,
      });
      return {
        engine,
        mentionRate: rate,
        avgRank: avgRank(er),
        officialCiteRate: officialCiteRate(er),
      };
    });

    for (const g of gaps.slice(0, 20)) {
      metrics.push({
        moduleId: this.id,
        key: "source_gap_score",
        dims: { ...dims, domain: g.domain },
        value: g.score,
        confidenceLabel: confidence,
        sourceRefs: refs,
      });
    }

    // ---- 逐问矩阵 ----
    const byQuestionEngine = new Map<string, AnswerAnnotation>();
    for (const r of rows) byQuestionEngine.set(`${r.questionId}::${r.engine}`, r);
    const matrix = config.question_set.map((q) =>
      engines.map((e) => matrixCell(byQuestionEngine.get(`${q.id}::${e}`))),
    );

    // ---- 覆盖 vs 排位 二分诊断 ----
    const findings: FindingDraft[] = [];
    if (mentionRate != null) {
      const lowCoverage = mentionRate < 0.5;
      const poorRank = rank != null && rank > 3;

      let title: string;
      let statement: string;
      let severity: "info" | "warn" | "critical";

      if (lowCoverage && poorRank) {
        title = "覆盖与排位双弱";
        statement = `${config.brand.name} 在 ${Math.round(mentionRate * 100)}% 的买家提问中被提及, 且被提及时平均位次为 ${rank!.toFixed(1)}. 覆盖与排位同时偏弱 — 先补覆盖再优化排位, 否则优化排位的收益被小分母摊薄.`;
        severity = "critical";
      } else if (lowCoverage) {
        title = "主矛盾: 覆盖不足 (被想到得太少)";
        statement = `被提及率仅 ${Math.round(mentionRate * 100)}%, 但一旦被提及, 平均位次 ${rank != null ? rank.toFixed(1) : "不可计算"} 尚可. 问题不在说服力, 而在 AI 根本没把品牌纳入候选集 — 应扩内容覆盖面与场景词.`;
        severity = "warn";
      } else if (poorRank) {
        title = "主矛盾: 排位靠后 (想到了但排得低)";
        statement = `被提及率 ${Math.round(mentionRate * 100)}% 已属健康, 但平均位次 ${rank!.toFixed(1)} 偏后. AI 认得品牌却不优先推荐 — 应强化权威信源背书与对比性证据.`;
        severity = "warn";
      } else {
        title = "覆盖与排位均健康";
        statement = `被提及率 ${Math.round(mentionRate * 100)}%, 平均位次 ${rank != null ? rank.toFixed(1) : "不可计算"}. 维持现有内容节奏, 关注竞品增量.`;
        severity = "info";
      }

      findings.push({
        moduleId: this.id,
        title,
        statement,
        confidenceLabel: confidence,
        severity,
        evidence: [{ ai_mention_rate: mentionRate, avg_rank: rank, geo_score: geo.total }],
      });
    }

    const zeroLayers = Object.entries(layerAppearance).filter(([, v]) => v === 0);
    if (zeroLayers.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "漏斗断层",
        statement: `在 ${zeroLayers.map(([l]) => l).join(", ")} 层完全未被提及, 该阶段的买家需求整体流向竞品.`,
        confidenceLabel: confidence,
        severity: "critical",
        evidence: zeroLayers.map(([layer]) => ({ layer })),
      });
    }

    // ---- Suggestions → X2 ----
    const suggestions = gaps
      .filter((g) => g.brandAbsent && g.score > 0)
      .slice(0, 10)
      .map((g) => ({
        action: `在 ${g.domain} 建立内容存在 (该域被 AI 引用 ${g.citations} 次, 主品全程缺席)`,
        targetSurface: g.domain,
        sourceModule: this.id,
        priority: g.score,
        dualEngine: true,
        evidence: `source_gap_score=${g.score}, citations=${g.citations}`,
      }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "FunnelBars", title: "漏斗分层出现率", dataKey: "funnelStages" },
        { component: "DataTable", title: "分引擎表现", dataKey: "perEngine" },
        { component: "MatrixHeatmap", title: "逐问 × 引擎矩阵", dataKey: "matrix" },
        { component: "DataTable", title: "Source Gap — 优先内容处方", dataKey: "sourceGap" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier,
        kpis: [
          { label: "GEO 总分", value: geo.total.toFixed(1), sub: "满分 100", accent: "br" },
          { label: "AI 提及率", value: mentionRate == null ? "—" : `${Math.round(mentionRate * 100)}%`, sub: qualifier, accent: "bl" },
          { label: "平均位次", value: rank == null ? "—" : rank.toFixed(1), sub: "越小越靠前", accent: "gr" },
          { label: "官网引用率", value: official == null ? "—" : `${Math.round(official * 100)}%`, sub: "多URL只记一次", accent: "am" },
        ],
        geoBreakdown: geo,
        funnelStages: Object.entries(layerAppearance).map(([label, v]) => ({
          label,
          value: v == null ? 0 : Math.round(v * 100),
          display: v == null ? "未采集" : `${Math.round(v * 100)}%`,
        })),
        perEngine,
        matrix: {
          rowLabels: config.question_set.map((q) => q.text),
          colLabels: engines,
          cells: matrix,
        },
        sourceGap: gaps.slice(0, 15),
        sentiment,
        sov: shareOfVoice,
      },
    };
  }
}
