import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M5 · PR 投放量与结构 (03_Data_Workflow §4).
 *
 * Answers "how much was published, on what class of media, for which SKU, and
 * on what rhythm". It is the driver series M6 correlates against — without M5's
 * daily cadence there is nothing to attribute downstream movement to.
 */

/** One PR/media article as it arrives from a `pr` collector. */
export interface PrPayload {
  brandScope: string;
  url?: string;
  domain: string;
  title: string;
  text?: string;
  /** ISO date/timestamp. Absent ⇒ the article cannot enter the cadence series. */
  publishedAt?: string;
}

export type MediaTier = "顶级媒体" | "垂直媒体" | "聚合转载" | "其他";

/**
 * 媒体分级 — a documented, auditable map, not a guess.
 *
 * The tier drives 资源优先级 conclusions, so a wrong tier is worse than an
 * unknown one: an unrecognised domain resolves to 其他 and is reported as such,
 * never inferred from the domain string (a ".com" tells us nothing about reach).
 *
 * Rationale per bucket:
 *  顶级媒体 — national/mainstream tech-consumer outlets with their own audience
 *             and editorial standards; a placement here is a reach event.
 *  垂直媒体 — category-specialist outlets and forums; lower reach, higher
 *             authority with in-market buyers, and the sources AI engines cite.
 *  聚合转载 — wire services, deal aggregators and syndication endpoints. Volume
 *             here inflates 声量 without adding a distinct audience (M9's job).
 */
const MEDIA_TIER_MAP: Record<string, MediaTier> = {
  // ---- 顶级媒体 ----
  "cnet.com": "顶级媒体",
  "theverge.com": "顶级媒体",
  "wired.com": "顶级媒体",
  "engadget.com": "顶级媒体",
  "techcrunch.com": "顶级媒体",
  "nytimes.com": "顶级媒体",
  "wsj.com": "顶级媒体",
  "forbes.com": "顶级媒体",
  "usatoday.com": "顶级媒体",
  "washingtonpost.com": "顶级媒体",
  "bloomberg.com": "顶级媒体",
  "reuters.com": "顶级媒体",

  // ---- 垂直媒体 ----
  "rtings.com": "垂直媒体",
  "tomsguide.com": "垂直媒体",
  "tomshardware.com": "垂直媒体",
  "techradar.com": "垂直媒体",
  "digitaltrends.com": "垂直媒体",
  "pcmag.com": "垂直媒体",
  "avsforum.com": "垂直媒体",
  "hdtvtest.co.uk": "垂直媒体",
  "displayspecifications.com": "垂直媒体",
  "reviewed.com": "垂直媒体",
  "flatpanelshd.com": "垂直媒体",
  "soundandvision.com": "垂直媒体",

  // ---- 聚合转载 ----
  "prnewswire.com": "聚合转载",
  "businesswire.com": "聚合转载",
  "globenewswire.com": "聚合转载",
  "einpresswire.com": "聚合转载",
  "slickdeals.net": "聚合转载",
  "dealnews.com": "聚合转载",
  "retailmenot.com": "聚合转载",
  "coupons.com": "聚合转载",
  "coupons.example.com": "聚合转载",
  "msn.com": "聚合转载",
  "yahoo.com": "聚合转载",
  "news.google.com": "聚合转载",
};

/** Normalise a host so www./subdomain noise does not defeat the tier lookup. */
function normalizeDomain(domain: string): string {
  return domain.toLowerCase().trim().replace(/^www\./, "");
}

/**
 * Classify a domain into a media tier. Unknown domains return 其他 — the module
 * reports how many landed there so the reader can see the coverage of the map
 * itself rather than trusting a silently-guessed distribution.
 */
export function classifyMediaTier(domain: string): MediaTier {
  const d = normalizeDomain(domain);
  if (MEDIA_TIER_MAP[d]) return MEDIA_TIER_MAP[d];

  // A known publisher reached via a subdomain (eg. news.samsung.com) still
  // belongs to its parent's tier. Only exact parent matches count — no fuzzy
  // substring matching, which would classify "notcnet.com" as CNET.
  const parts = d.split(".");
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join(".");
    if (MEDIA_TIER_MAP[parent]) return MEDIA_TIER_MAP[parent];
  }
  return "其他";
}

/** YYYY-MM-DD in UTC, so cadence buckets are stable regardless of run timezone. */
function toDayKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Which SKU is this article about? Only an explicit SKU/ASIN token in the title
 * counts. Guessing from category words would attribute generic category posts to
 * a flagship and make per_sku look like a real allocation of spend.
 */
function matchSku(title: string, skus: string[]): string | null {
  const t = title.toLowerCase();
  for (const sku of skus) {
    // SKU codes in headlines drop the vendor prefix and the dashes ("QX9 65").
    const tokens = sku.toLowerCase().split(/[-_\s]+/).filter((s) => s.length >= 2);
    const distinctive = tokens.filter((s) => !/^\d+$/.test(s));
    if (distinctive.length === 0) continue;
    if (distinctive.every((tok) => t.includes(tok))) return sku;
  }
  return null;
}

export class M5PrModule implements AnalysisModule {
  readonly id = "m5";
  readonly name = "PR 投放量与结构";
  readonly requires = ["pr"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const prRecords = ctx.rawRecords.filter((r) => r.sourceType === "pr");

    if (prRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集 PR/媒体投放记录, M5 投放量与结构不可计算 — 同时 M6 归因失去驱动序列",
      );
    }

    // Article counts are a direct census of what was collected, hence measured;
    // sample runs are relabelled downstream by the demo orchestrator.
    const confidence: ConfidenceLabel = "measured";

    const rows = prRecords.map((r) => {
      const p = r.payload as PrPayload;
      return {
        rawId: r.id,
        brandScope: p.brandScope ?? config.brand.name,
        domain: normalizeDomain(p.domain ?? ""),
        tier: classifyMediaTier(p.domain ?? ""),
        title: p.title ?? "",
        day: p.publishedAt ? toDayKey(p.publishedAt) : null,
      };
    });

    const scopes = [...new Set(rows.map((r) => r.brandScope))];
    const brandRows = rows.filter((r) => r.brandScope === config.brand.name);
    const metrics: MetricDraft[] = [];

    // ---- pr_volume, per 主体. dims keep scopes un-summable: the brand's 18
    // articles and a competitor's 60 are different populations, not a total. ----
    for (const scope of scopes) {
      const scoped = rows.filter((r) => r.brandScope === scope);
      metrics.push({
        moduleId: this.id,
        key: "pr_volume",
        dims: { brand_scope: scope },
        value: scoped.length,
        confidenceLabel: confidence,
        sourceRefs: scoped.map((r) => r.rawId),
      });
    }

    // ---- pr_tier_share, per (主体 × 分级) ----
    const TIERS: MediaTier[] = ["顶级媒体", "垂直媒体", "聚合转载", "其他"];
    const tierShare: { brandScope: string; tier: MediaTier; count: number; share: number }[] = [];

    for (const scope of scopes) {
      const scoped = rows.filter((r) => r.brandScope === scope);
      for (const tier of TIERS) {
        const inTier = scoped.filter((r) => r.tier === tier);
        const share = scoped.length === 0 ? null : inTier.length / scoped.length;
        tierShare.push({
          brandScope: scope,
          tier,
          count: inTier.length,
          share: share ?? 0,
        });
        metrics.push({
          moduleId: this.id,
          key: "pr_tier_share",
          dims: { brand_scope: scope, tier },
          value: share,
          confidenceLabel: confidence,
          // A 0% tier is still a measurement over the scope's whole corpus, so
          // it must cite that corpus — citing only the (empty) in-tier set would
          // leave a labelled number with nothing to trace back to.
          sourceRefs: inTier.length > 0 ? inTier.map((r) => r.rawId) : scoped.map((r) => r.rawId),
          notCollected: share == null,
          notCollectedReason: share == null ? `${scope} 无投放记录, 分级占比无分母` : undefined,
        });
      }
    }

    // ---- pr_per_sku — brand only; a competitor's SKU list is not enumerated
    // in config with the same fidelity, so a per-SKU split there would be a
    // guess about their portfolio rather than a measurement. ----
    const skuNames = config.brand.product_skus.map((s) => s.sku);
    const perSku = skuNames.map((sku) => {
      const hits = brandRows.filter((r) => matchSku(r.title, [sku]));
      return { sku, count: hits.length, refs: hits.map((h) => h.rawId) };
    });
    const unattributed = brandRows.filter((r) => matchSku(r.title, skuNames) == null).length;

    for (const s of perSku) {
      metrics.push({
        moduleId: this.id,
        key: "pr_per_sku",
        dims: { sku: s.sku },
        value: s.count,
        confidenceLabel: confidence,
        // Zero hits is a real finding about a real corpus — cite the corpus that
        // was searched, so "0 articles" is traceable rather than unsourced.
        sourceRefs: s.refs.length > 0 ? s.refs : brandRows.map((r) => r.rawId),
      });
    }

    // ---- pr_daily_cadence — the series M6 consumes. Articles with no
    // publishedAt cannot be placed on a date and are excluded from the series
    // rather than dumped onto the run date, which would manufacture a burst. ----
    const dated = brandRows.filter((r): r is typeof r & { day: string } => r.day != null);
    const undatedCount = brandRows.length - dated.length;

    const byDay = new Map<string, number>();
    for (const r of dated) byDay.set(r.day, (byDay.get(r.day) ?? 0) + 1);
    const cadence = [...byDay.entries()]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

    metrics.push({
      moduleId: this.id,
      key: "pr_daily_cadence",
      dims: { brand_scope: config.brand.name },
      valueJson: cadence.length > 0 ? cadence : undefined,
      confidenceLabel: confidence,
      sourceRefs: dated.map((r) => r.rawId),
      notCollected: cadence.length === 0,
      notCollectedReason:
        cadence.length === 0 ? "PR 记录缺 publishedAt, 无法构建日级发稿节奏序列" : undefined,
    });

    // ---- Findings ----
    const findings: FindingDraft[] = [];

    // 峰值集中度 — bursty (周脉冲) vs steady. Top-3-day share against the
    // uniform baseline: with N days of activity, 3 days would naturally carry
    // 3/N of the volume, so the excess over that is what "bursty" means.
    if (cadence.length >= 3) {
      const totalDated = cadence.reduce((a, c) => a + c.count, 0);
      const top3 = [...cadence]
        .sort((a, b) => b.count - a.count)
        .slice(0, 3);
      const top3Share = totalDated === 0 ? null : top3.reduce((a, c) => a + c.count, 0) / totalDated;
      const uniformBaseline = 3 / cadence.length;

      if (top3Share != null) {
        metrics.push({
          moduleId: this.id,
          key: "pr_cadence_top3_share",
          dims: { brand_scope: config.brand.name },
          value: top3Share,
          confidenceLabel: confidence,
          sourceRefs: dated.map((r) => r.rawId),
        });

        // Bursty = the top 3 days carry both (a) clearly more than a uniform
        // drip would put there, and (b) a materially large slice in absolute
        // terms. The relative test alone is too lenient when there are few
        // active days (with 6 active days uniform is already 50%), and the
        // absolute test alone would call every short window bursty.
        const bursty = top3Share >= uniformBaseline * 1.5 && top3Share >= 0.4;
        findings.push({
          moduleId: this.id,
          title: bursty ? "发稿节奏: 脉冲式集中" : "发稿节奏: 分散平稳",
          statement: bursty
            ? `${cadence.length} 个有稿日中, 峰值 3 天承载 ${Math.round(top3Share * 100)}% 的发稿量 (均匀分布下应为 ${Math.round(uniformBaseline * 100)}%). 投放是脉冲式的 — 适合配合促销窗打集中声量, 但脉冲之间的空窗期 AI 与搜索侧没有新鲜内容可抓.`
            : `峰值 3 天仅占 ${Math.round(top3Share * 100)}% (均匀基线 ${Math.round(uniformBaseline * 100)}%), 发稿分散在 ${cadence.length} 天. 常态化供稿有利于持续被检索, 但缺少可被媒体二次放大的集中事件.`,
          confidenceLabel: confidence,
          severity: bursty ? "warn" : "info",
          evidence: [{ top3Share, uniformBaseline, activeDays: cadence.length, peaks: top3 }],
        });
      }
    } else if (brandRows.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "发稿节奏不可判定",
        statement: `本品 ${brandRows.length} 篇投放中仅 ${dated.length} 篇带发布日期, 有稿日不足 3 天, 节奏集中度无法计算. 周期监控第 2 轮起可积累真节奏.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    // 分级主导 — which tier absorbed the budget.
    const brandTierCounts = TIERS.map((tier) => ({
      tier,
      count: brandRows.filter((r) => r.tier === tier).length,
    }));
    const dominant = [...brandTierCounts].sort((a, b) => b.count - a.count)[0];

    if (dominant && brandRows.length > 0 && dominant.count > 0) {
      const share = dominant.count / brandRows.length;
      const syndicationShare =
        brandRows.filter((r) => r.tier === "聚合转载").length / brandRows.length;

      findings.push({
        moduleId: this.id,
        title: `投放结构以「${dominant.tier}」为主`,
        statement:
          dominant.tier === "聚合转载"
            ? `本品 ${Math.round(share * 100)}% 的投放落在聚合/转载渠道. 这类渠道贡献可数的篇数但不贡献独立读者, 也很少被 AI 引擎当作权威信源引用 — 篇数指标好看, 可见度不涨.`
            : dominant.tier === "其他"
              ? `本品 ${Math.round(share * 100)}% 的投放域名不在已知媒体分级表内, 因此归为「其他」. 这不是低质判定, 而是分级覆盖不足 — 需补齐媒体库后才能给结构结论.`
              : `本品 ${Math.round(share * 100)}% 的投放落在${dominant.tier}${
                  syndicationShare > 0.2 ? `, 另有 ${Math.round(syndicationShare * 100)}% 为聚合转载` : ""
                }. ${
                  dominant.tier === "垂直媒体"
                    ? "垂直媒体是 AI 引擎在品类问题上的高频引用源, 该结构对 GEO 有利, 但对泛人群认知的覆盖有限."
                    : "顶级媒体带来广域曝光, 但品类决策层的引用更依赖垂直评测源, 两者需要配比而非替代."
                }`,
        confidenceLabel: confidence,
        severity: dominant.tier === "聚合转载" ? "warn" : "info",
        evidence: [{ tierCounts: brandTierCounts, total: brandRows.length }],
      });
    }

    const otherCount = brandRows.filter((r) => r.tier === "其他").length;
    if (otherCount > 0) {
      findings.push({
        moduleId: this.id,
        title: `${otherCount} 篇域名未分级`,
        statement: `${otherCount}/${brandRows.length} 篇投放的域名不在媒体分级表中, 已标为「其他」而非按域名猜测层级. 分级占比应按此覆盖率折扣阅读.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    if (undatedCount > 0) {
      findings.push({
        moduleId: this.id,
        title: `${undatedCount} 篇缺发布日期`,
        statement: `${undatedCount} 篇投放无 publishedAt, 未计入日节奏序列 (未归到运行日, 以免制造虚假峰值). 总量指标包含它们, 节奏指标不包含 — 两者分母不同, 不可互推.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    // ---- Suggestions: reallocate toward the tier that actually gets cited ----
    const suggestions = [];
    const syndication = brandRows.filter((r) => r.tier === "聚合转载").length;
    if (brandRows.length > 0 && syndication / brandRows.length > 0.3) {
      suggestions.push({
        action: `将聚合/转载预算 (${syndication}/${brandRows.length} 篇) 转向垂直评测源, 换取可被 AI 引用的独立内容`,
        sourceModule: this.id,
        priority: syndication,
        dualEngine: true,
        evidence: `聚合转载占比 ${Math.round((syndication / brandRows.length) * 100)}%`,
      });
    }
    for (const s of perSku.filter((x) => x.count === 0).slice(0, 5)) {
      suggestions.push({
        action: `${s.sku} 本轮零投放 — 若为在售主推 SKU, 需补机型级内容`,
        targetSurface: s.sku,
        sourceModule: this.id,
        priority: 3,
        dualEngine: false,
        evidence: "pr_per_sku=0",
      });
    }

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "StackedBar", title: "媒体分级结构", dataKey: "tierShare" },
        { component: "BarChart", title: "每日发稿节奏", dataKey: "cadenceChart" },
        { component: "DataTable", title: "机型发稿表", dataKey: "perSku" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${prRecords.length}篇·${scopes.length}主体·${cadence.length}有稿日`,
        kpis: [
          {
            label: "本品发稿量",
            value: String(brandRows.length),
            sub: `共 ${prRecords.length} 篇含竞品`,
            accent: "br",
          },
          {
            label: "顶级+垂直占比",
            value:
              brandRows.length === 0
                ? "未采集"
                : `${Math.round(
                    (brandRows.filter((r) => r.tier === "顶级媒体" || r.tier === "垂直媒体").length /
                      brandRows.length) *
                      100,
                  )}%`,
            sub: `聚合转载 ${syndication} 篇`,
            accent: "gr",
          },
          {
            label: "有稿日数",
            value: cadence.length === 0 ? "未采集" : String(cadence.length),
            sub: undatedCount > 0 ? `${undatedCount} 篇缺日期` : "日级节奏",
            accent: "bl",
          },
          {
            label: "覆盖 SKU",
            value: `${perSku.filter((s) => s.count > 0).length}/${perSku.length}`,
            sub: `${unattributed} 篇未归机型`,
            accent: "rd",
          },
        ],
        tierShare,
        cadence,
        cadenceChart: cadence.map((c) => ({ label: c.date, value: c.count })),
        perSku: perSku.map((s) => ({ sku: s.sku, count: s.count })),
        unattributed,
        undatedCount,
      },
    };
  }
}
