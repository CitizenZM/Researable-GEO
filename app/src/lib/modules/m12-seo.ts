import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { domainOccupancy, ice, lostDemand } from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { SerpPayload } from "@/lib/collectors/serp";
import type { ConfidenceLabel, VisibilityConfig } from "@/lib/config/schema";

/**
 * M12 · SEO 关键词战场 + ICE.
 *
 * Answers "where is category demand actually being lost" on the search side,
 * and ranks what to attack first. Feeds X1's second diagnosis rule, which
 * cannot converge without it.
 */

/**
 * 可攻性 attackability ∈ [0,1] — how winnable a keyword looks.
 *
 * Rises when the SERP has an unclaimed opening (a PAA block or featured
 * snippet to capture) and falls when the top 10 is dominated by entrenched
 * mega-domains. This is a heuristic over observable SERP shape, not a
 * measurement — metrics derived from it stay `estimated`.
 */
export function attackability(p: SerpPayload): number {
  let score = 0.5;

  // An open PAA block is a cheap entry point.
  if (p.paa.length >= 3) score += 0.15;
  if (p.features.includes("featured_snippet")) score += 0.1;

  // Retail giants and mega-publishers are expensive to displace.
  const entrenched = new Set([
    "amazon.com",
    "bestbuy.com",
    "walmart.com",
    "target.com",
    "wikipedia.org",
    "youtube.com",
    "reddit.com",
  ]);
  const entrenchedCount = p.domains.slice(0, 5).filter((d) => entrenched.has(d)).length;
  score -= entrenchedCount * 0.08;

  // Already ranking means the ground is provably winnable.
  if (p.brandRanked) score += 0.2;

  return Math.max(0.05, Math.min(1, score));
}

/**
 * 卖点相关度 — does this keyword map to something the brand actually sells?
 * Config-declared mapping is authoritative; absent that, fall back to a
 * conservative mid value rather than assuming perfect relevance.
 */
function uspRelevance(term: string, config: VisibilityConfig): number {
  const kw = config.keyword_set.find((k) => k.term === term);
  if (!kw) return 0.5;
  if (!kw.mapped_usp) return 0.5;

  const usps = config.brand.product_skus
    .map((s) => s.core_usp?.toLowerCase())
    .filter((v): v is string => Boolean(v));
  const mapped = kw.mapped_usp.toLowerCase();

  // An explicit mapping that matches a real SKU USP is the strongest signal.
  if (usps.some((u) => u.includes(mapped) || mapped.includes(u))) return 1;
  return 0.75;
}

export class M12SeoModule implements AnalysisModule {
  readonly id = "m12";
  readonly name = "SEO 关键词战场 + ICE";
  readonly requires = ["serp"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const serpRecords = ctx.rawRecords.filter((r) => r.sourceType === "serp");

    if (config.keyword_set.length === 0) {
      return notCollected(this.id, "config.keyword_set 为空, 无 SEO 关键词可分析");
    }
    if (serpRecords.length === 0) {
      return notCollected(this.id, "SERP 未采集, M12 全部指标不可计算");
    }

    // SERP here is LLM-approximated; a real SERP API would raise this to measured.
    const confidence: ConfidenceLabel = "estimated";
    const refs = serpRecords.map((r) => r.id);

    const rows = serpRecords.map((r) => ({ id: r.id, p: r.payload as SerpPayload }));
    const intentWeights = config.weights.ice.intent_weight;

    // ---- Per-keyword ICE ----
    const scored = rows.map(({ id, p }) => {
      const atk = attackability(p);
      const rel = uspRelevance(p.term, config);
      const w = intentWeights[p.intent] ?? 1;
      return {
        rawId: id,
        term: p.term,
        intent: p.intent,
        monthlyVolume: p.monthlyVolume,
        volumeConfidence: p.volumeConfidence,
        brandRanked: p.brandRanked,
        brandPosition: p.brandPosition,
        attackability: atk,
        uspRelevance: rel,
        intentWeight: w,
        ice: ice({
          monthlyVolume: p.monthlyVolume,
          uspRelevance: rel,
          intentWeight: w,
          attackability: atk,
        }),
        domains: p.domains,
        paa: p.paa,
        features: p.features,
      };
    });

    const metrics: MetricDraft[] = [];

    for (const s of scored) {
      const dims = { term: s.term, intent: s.intent };
      metrics.push({
        moduleId: this.id,
        key: "ice",
        dims,
        value: s.ice,
        confidenceLabel: confidence,
        sourceRefs: [s.rawId],
        // A null ICE means volume was never collected — say so rather than 0.
        notCollected: s.ice == null,
        notCollectedReason: s.ice == null ? "该词月搜量未采集, ICE 不可计算" : undefined,
      });
      metrics.push({
        moduleId: this.id,
        key: "attackability",
        dims,
        value: s.attackability,
        confidenceLabel: confidence,
        sourceRefs: [s.rawId],
      });
    }

    // ---- 域名占位 ----
    const occupancy = domainOccupancy(
      rows.map(({ p }) => ({ term: p.term, domains: p.domains })),
    );
    for (const o of occupancy.slice(0, 20)) {
      metrics.push({
        moduleId: this.id,
        key: "domain_occupancy",
        dims: { domain: o.domain },
        value: o.count,
        confidenceLabel: confidence,
        sourceRefs: refs,
      });
    }

    // ---- 漏走需求量 ----
    const lost = lostDemand(
      scored.map((s) => ({ monthlyVolume: s.monthlyVolume, brandRanked: s.brandRanked })),
    );
    metrics.push({
      moduleId: this.id,
      key: "lost_demand",
      dims: { scope: "all_keywords" },
      value: lost.value,
      confidenceLabel: lost.confidence,
      sourceRefs: refs,
    });

    // ---- 品类词上榜率 — this is what X1 rule ② consumes ----
    const categoryTerms = scored.filter((s) => s.intent !== "navigational");
    const rankedShare =
      categoryTerms.length === 0
        ? null
        : categoryTerms.filter((s) => s.brandRanked).length / categoryTerms.length;

    metrics.push({
      moduleId: this.id,
      key: "category_keyword_ranked",
      dims: { scope: "non_navigational" },
      value: rankedShare,
      confidenceLabel: confidence,
      sourceRefs: refs,
      notCollected: rankedShare == null,
      notCollectedReason: rankedShare == null ? "无非导航类关键词" : undefined,
    });

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const brandTerms = scored.filter((s) => s.intent === "navigational");
    const brandRankedShare =
      brandTerms.length === 0
        ? null
        : brandTerms.filter((s) => s.brandRanked).length / brandTerms.length;

    if (rankedShare != null) {
      // 「占品牌名, 丢品类需求」— the signature failure this module exists to catch.
      const ownsBrandLosesCategory =
        brandRankedShare != null && brandRankedShare >= 0.8 && rankedShare < 0.3;

      findings.push({
        moduleId: this.id,
        title: ownsBrandLosesCategory ? "占品牌名, 丢品类需求" : "品类词上榜概况",
        statement: ownsBrandLosesCategory
          ? `品牌词上榜 ${Math.round(brandRankedShare * 100)}%, 但品类词仅 ${Math.round(rankedShare * 100)}%. 搜索侧只接住了已经知道品牌的人, 没有接住正在选品的人 — 这部分需求整体流向竞品.`
          : `非导航类关键词上榜率 ${Math.round(rankedShare * 100)}%${
              lost.value > 0 ? `, 未上榜词合计月搜 ${lost.value.toLocaleString()}` : ""
            }.`,
        confidenceLabel: confidence,
        severity: ownsBrandLosesCategory ? "critical" : rankedShare < 0.5 ? "warn" : "info",
        evidence: [{ category_ranked: rankedShare, brand_ranked: brandRankedShare }],
      });
    }

    if (lost.missingVolume > 0) {
      findings.push({
        moduleId: this.id,
        title: "漏走需求量为下限",
        statement: `${lost.missingVolume} 个未上榜关键词缺月搜量数据, ${lost.value.toLocaleString()} 是实际漏走量的下限而非全量.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    const topOccupier = occupancy[0];
    if (topOccupier && topOccupier.count >= Math.ceil(scored.length * 0.5)) {
      findings.push({
        moduleId: this.id,
        title: "SERP 被单一域名主导",
        statement: `${topOccupier.domain} 出现在 ${topOccupier.count}/${scored.length} 个关键词的前10, 是该品类搜索侧的实际守门人.`,
        confidenceLabel: confidence,
        severity: "warn",
      });
    }

    // ---- Suggestions: ICE-ranked attack list ----
    const iceRanked = scored
      .filter((s) => s.ice != null && !s.brandRanked)
      .sort((a, b) => (b.ice ?? 0) - (a.ice ?? 0));

    const suggestions = iceRanked.slice(0, 10).map((s) => ({
      action: `攻「${s.term}」(ICE ${Math.round(s.ice!)}, ${s.intent}${
        s.paa.length > 0 ? `, 可承接 ${s.paa.length} 条 PAA` : ""
      })`,
      targetSurface: s.term,
      sourceModule: this.id,
      priority: Math.round(s.ice!),
      // A page built for a keyword earns a Google rank AND becomes citable by AI.
      dualEngine: true,
      evidence: `ice=${Math.round(s.ice!)}, attackability=${s.attackability.toFixed(2)}, vol=${
        s.monthlyVolume ?? "未采集"
      }`,
    }));

    // ---- 落地页蓝图 ----
    const blueprints = iceRanked.slice(0, 6).map((s) => ({
      term: s.term,
      intent: s.intent,
      ice: Math.round(s.ice!),
      paa: s.paa,
      competitorsToBeat: s.domains.slice(0, 3),
    }));

    const paaPool = [...new Set(scored.flatMap((s) => s.paa))];

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "BarChart", title: "ICE 优先级", dataKey: "iceChart" },
        { component: "DataTable", title: "关键词 SERP 表", dataKey: "serpTable" },
        { component: "BarChart", title: "域名占位", dataKey: "occupancyChart" },
        { component: "DataTable", title: "落地页蓝图", dataKey: "blueprints" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${scored.length}词·SERP近似`,
        kpis: [
          {
            label: "品类词上榜率",
            value: rankedShare == null ? "未采集" : `${Math.round(rankedShare * 100)}%`,
            sub: `${categoryTerms.length} 个非导航词`,
            accent: "br",
          },
          {
            label: "漏走需求量",
            value: lost.value.toLocaleString(),
            sub: lost.missingVolume > 0 ? `下限·${lost.missingVolume}词缺量` : "月搜合计",
            accent: "rd",
          },
          {
            label: "已上榜词",
            value: String(scored.filter((s) => s.brandRanked).length),
            sub: `共 ${scored.length} 词`,
            accent: "gr",
          },
          {
            label: "PAA 可承接",
            value: String(paaPool.length),
            sub: "去重后问题数",
            accent: "bl",
          },
        ],
        iceChart: iceRanked.slice(0, 12).map((s) => ({
          label: s.term,
          value: Math.round(s.ice!),
        })),
        serpTable: scored.map((s) => ({
          term: s.term,
          intent: s.intent,
          monthlyVolume: s.monthlyVolume,
          brandPosition: s.brandPosition,
          ice: s.ice == null ? null : Math.round(s.ice),
          attackability: Number(s.attackability.toFixed(2)),
          top3: s.domains.slice(0, 3).join(", "),
        })),
        occupancyChart: occupancy.slice(0, 10).map((o) => ({
          label: o.domain,
          value: o.count,
        })),
        blueprints,
        paaPool,
        lostDemand: lost,
      },
    };
  }
}
