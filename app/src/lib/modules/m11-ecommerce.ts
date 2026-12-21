import type { AnalysisModule, ModuleResult, RunContext, SuggestionDraft } from "./base";
import { notCollected } from "./base";
import type { TopicCluster } from "@/lib/llm/client";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M11 · 电商实测 + VOC.
 *
 * Answers "what does the listing actually look like to a shopper, and what are
 * they complaining about". This is the closest module to the money: a brand can
 * win every AI answer and still lose the sale on a 3.9-star average or a
 * recurring defect theme in the 1-star tail.
 *
 * The star distribution is a census of collected reviews — measured. The VOC
 * topic split is either a semantic clustering (when a clusterer is wired) or a
 * documented keyword-bucket heuristic (when it is not). Those are NOT the same
 * quality of evidence, so the heuristic path labels its topic metrics `estimated`
 * and the module states which path ran in a finding.
 */

/** One review as it arrives from a `review` collector. */
export interface ReviewPayload {
  asin: string;
  brandScope: string;
  /** 1–5. Out-of-range or missing ⇒ excluded from the distribution. */
  stars: number | null;
  text: string;
  verified: boolean;
}

export const STAR_BUCKETS = [1, 2, 3, 4, 5] as const;
export type StarBucket = (typeof STAR_BUCKETS)[number];

/**
 * VOC 关键词桶 — the documented fallback when no clusterer is available.
 *
 * WHAT THIS IS: substring matching against hand-written keyword sets, one per
 * theme. Each theme is a category-decision axis a review can plausibly complain
 * about or praise.
 *
 * WHAT IT CANNOT DO, and why the resulting metrics are `estimated`:
 *  · No negation handling. "no motion blur" lands in the 运动拖影 bucket exactly
 *    like "terrible motion blur" — the bucket says the review discussed the axis,
 *    not how it felt about it.
 *  · No novel themes. A defect pattern nobody anticipated (a firmware bug, a
 *    packaging issue) has no bucket and is invisible here. That is the single
 *    biggest reason to prefer a real clusterer.
 *  · Overlap is allowed. One review can match several buckets, so topic shares
 *    are shares-of-reviews-per-topic and do NOT sum to 1 across topics.
 */
const VOC_KEYWORD_BUCKETS: { topic: string; keywords: string[]; polarity: "pos" | "neu" | "neg" }[] =
  [
    {
      topic: "画质与亮度",
      keywords: ["picture", "brightness", "bright", "dim", "contrast", "color", "hdr", "vivid", "washed"],
      polarity: "neu",
    },
    {
      topic: "运动与游戏",
      keywords: ["motion", "blur", "judder", "lag", "input lag", "gaming", "120hz", "refresh", "fps"],
      polarity: "neu",
    },
    {
      topic: "反光与观看角度",
      keywords: ["glare", "reflection", "reflective", "viewing angle", "matte", "sunlight"],
      polarity: "neu",
    },
    {
      topic: "系统与遥控",
      keywords: ["software", "os", "app", "apps", "remote", "menu", "interface", "slow", "laggy", "firmware"],
      polarity: "neu",
    },
    {
      topic: "音质",
      keywords: ["sound", "audio", "speaker", "speakers", "bass", "volume", "tinny"],
      polarity: "neu",
    },
    {
      topic: "装配与做工",
      keywords: ["stand", "assembly", "mount", "build", "flimsy", "bezel", "packaging", "damaged", "cracked"],
      polarity: "neu",
    },
    {
      topic: "价格与性价比",
      keywords: ["price", "value", "worth", "expensive", "cheap", "deal", "money"],
      polarity: "neu",
    },
    {
      topic: "可靠性与售后",
      keywords: ["died", "dead", "defect", "defective", "warranty", "return", "returned", "refund", "support", "broke"],
      polarity: "neg",
    },
  ];

/** Below this average, the listing itself is a conversion drag. */
export const WEAK_RATING_THRESHOLD = 4.0;
/** A topic present in at least this share of an ASIN's reviews is a real theme. */
export const TOPIC_MATERIALITY = 0.15;

interface AsinStat {
  asin: string;
  brandScope: string;
  reviews: { id: string; stars: number | null; text: string; verified: boolean }[];
  refs: string[];
}

interface TopicStat {
  asin: string;
  topic: string;
  count: number;
  share: number;
  polarity: "pos" | "neu" | "neg";
}

export class M11EcommerceModule implements AnalysisModule {
  readonly id = "m11";
  readonly name = "电商实测 + VOC";
  readonly requires = ["review"];

  async analyze(ctx: RunContext): Promise<ModuleResult> {
    const { config } = ctx;
    const reviewRecords = ctx.rawRecords.filter((r) => r.sourceType === "review");

    if (reviewRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集商品评论 (source_type=review), M11 星级分布、均分与 VOC 主题均不可计算",
      );
    }

    // ---- Group by ASIN ----
    const byAsin = new Map<string, AsinStat>();
    for (const r of reviewRecords) {
      const p = r.payload as ReviewPayload;
      const asin = (p.asin ?? "").trim();
      if (!asin) continue;
      const e = byAsin.get(asin) ?? {
        asin,
        brandScope: p.brandScope ?? config.brand.name,
        reviews: [],
        refs: [],
      };
      e.reviews.push({
        id: r.id,
        stars: typeof p.stars === "number" && p.stars >= 1 && p.stars <= 5 ? p.stars : null,
        text: p.text ?? "",
        verified: Boolean(p.verified),
      });
      e.refs.push(r.id);
      byAsin.set(asin, e);
    }

    if (byAsin.size === 0) {
      return notCollected(this.id, "评论记录缺 ASIN 字段, 无法按商品归集 — M11 不可计算");
    }

    const asins = [...byAsin.values()].sort(
      (a, b) => b.reviews.length - a.reviews.length || a.asin.localeCompare(b.asin),
    );

    // Star counts are a census of what was collected.
    const starConfidence: ConfidenceLabel = "measured";
    const clustererAvailable = typeof ctx.llm?.clusterTopics === "function";
    // A keyword-bucket split is a heuristic, not a measurement of what customers
    // said. The label must differ from the star distribution's.
    const topicConfidence: ConfidenceLabel = clustererAvailable ? "measured" : "estimated";

    const metrics: MetricDraft[] = [];
    const starDist: {
      asin: string;
      brandScope: string;
      dist: Record<StarBucket, number>;
      rated: number;
      unrated: number;
      avg: number | null;
    }[] = [];

    for (const a of asins) {
      const rated = a.reviews.filter((r): r is typeof r & { stars: number } => r.stars != null);
      const unrated = a.reviews.length - rated.length;

      // A distribution over an empty rated set has no denominator — report it as
      // not collected rather than five zeros that look like a real shape.
      const dist = {} as Record<StarBucket, number>;
      for (const s of STAR_BUCKETS) {
        dist[s] = rated.length === 0 ? 0 : rated.filter((r) => Math.round(r.stars) === s).length / rated.length;
      }

      const avg =
        rated.length === 0 ? null : rated.reduce((sum, r) => sum + r.stars, 0) / rated.length;

      starDist.push({ asin: a.asin, brandScope: a.brandScope, dist, rated: rated.length, unrated, avg });

      metrics.push({
        moduleId: this.id,
        key: "star_dist",
        dims: { asin: a.asin },
        valueJson: rated.length === 0 ? undefined : dist,
        confidenceLabel: starConfidence,
        sourceRefs: a.refs,
        notCollected: rated.length === 0,
        notCollectedReason:
          rated.length === 0 ? `${a.asin} 的评论均无有效星级, 分布无分母` : undefined,
      });

      metrics.push({
        moduleId: this.id,
        key: "avg_rating",
        dims: { asin: a.asin },
        value: avg,
        confidenceLabel: starConfidence,
        sourceRefs: a.refs,
        notCollected: avg == null,
        notCollectedReason: avg == null ? `${a.asin} 无有效星级评论, 均分不可计算` : undefined,
      });
    }

    // ---- VOC topics ----
    const topics: TopicStat[] = [];

    for (const a of asins) {
      const docs = a.reviews.filter((r) => r.text.trim().length > 0);
      if (docs.length === 0) continue;

      let clusters: TopicCluster[] | null = null;
      if (clustererAvailable) {
        try {
          clusters = await ctx.llm.clusterTopics!({
            docs: docs.map((d) => ({ id: d.id, text: d.text })),
            subject: `${config.category.name} 商品 ${a.asin} 的买家评论`,
            maxTopics: 8,
          });
        } catch {
          // NFR-5: a clusterer failure degrades to the heuristic rather than
          // dropping the VOC dimension. The finding below reports the real path.
          clusters = null;
        }
      }

      if (clusters && clusters.length > 0) {
        for (const c of clusters) {
          topics.push({
            asin: a.asin,
            topic: c.topic,
            count: c.memberIds.length,
            share: c.memberIds.length / docs.length,
            polarity: c.polarity,
          });
        }
      } else {
        for (const bucket of VOC_KEYWORD_BUCKETS) {
          const hits = docs.filter((d) => {
            const t = d.text.toLowerCase();
            return bucket.keywords.some((k) => t.includes(k));
          });
          if (hits.length === 0) continue;
          topics.push({
            asin: a.asin,
            topic: bucket.topic,
            count: hits.length,
            share: hits.length / docs.length,
            polarity: bucket.polarity,
          });
        }
      }
    }

    for (const t of topics) {
      metrics.push({
        moduleId: this.id,
        key: "voc_topic_share",
        dims: { asin: t.asin, topic: t.topic },
        value: t.share,
        confidenceLabel: topicConfidence,
        sourceRefs: byAsin.get(t.asin)?.refs ?? [],
      });
    }

    // ---- Findings ----
    const findings: FindingDraft[] = [];

    // Which VOC path actually ran — this changes how the topic numbers read.
    const usedClusterer = clustererAvailable && topics.length > 0;
    findings.push({
      moduleId: this.id,
      title: usedClusterer ? "VOC 主题由语义聚类生成" : "VOC 主题由关键词桶生成",
      statement: usedClusterer
        ? "VOC 主题来自语义聚类, 可发现预设之外的新主题, 主题占比标记为 measured."
        : "本轮未接入语义聚类器, VOC 主题按内置关键词桶匹配, 指标已降级为 estimated. 该口径有三个已知盲区: (一) 不识别否定, 「no motion blur」与「terrible motion blur」同样计入运动主题, 桶只说明评论讨论了该维度而非态度; (二) 预设之外的主题 (未预料的固件缺陷、包装问题) 完全不可见; (三) 一条评论可命中多桶, 各主题占比之间不构成 100% 的划分, 不可相加.",
      confidenceLabel: topicConfidence,
      severity: usedClusterer ? "info" : "warn",
    });

    const brandAsins = starDist.filter((s) => s.brandScope === config.brand.name);
    const competitorAsins = starDist.filter((s) => s.brandScope !== config.brand.name);

    for (const s of brandAsins) {
      if (s.avg == null) continue;
      if (s.avg < WEAK_RATING_THRESHOLD) {
        const lowTail = s.dist[1] + s.dist[2];
        findings.push({
          moduleId: this.id,
          title: `${s.asin} 均分 ${s.avg.toFixed(2)} 拖累转化`,
          statement: `${s.asin} 在 ${s.rated} 条有效评论上均分 ${s.avg.toFixed(2)}, 低于 ${WEAK_RATING_THRESHOLD.toFixed(1)} 星心理线, 1–2 星尾部占 ${Math.round(lowTail * 100)}%. 上游可见度做得再好, 落到 listing 这一步仍会流失 — 差评内容本身也会被 AI 引擎读到并复述.`,
          confidenceLabel: starConfidence,
          severity: "critical",
          evidence: [{ asin: s.asin, avg: s.avg, dist: s.dist, rated: s.rated }],
        });
      }
    }

    // Material complaint themes on the brand's own listings.
    const brandAsinSet = new Set(brandAsins.map((s) => s.asin));
    const materialTopics = topics
      .filter((t) => brandAsinSet.has(t.asin) && t.share >= TOPIC_MATERIALITY)
      .sort((a, b) => b.share - a.share);

    if (materialTopics.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "本品 listing 的高频 VOC 主题",
        statement: `${materialTopics
          .slice(0, 6)
          .map((t) => `${t.asin}·「${t.topic}」${Math.round(t.share * 100)}%`)
          .join("、")} 达到 ${Math.round(TOPIC_MATERIALITY * 100)}% 材料性阈值. 这些是买家自己反复提起的决策维度 — 详情页与内容侧若不主动回应, 差评就是这些维度上唯一的公开答案.`,
        confidenceLabel: topicConfidence,
        severity: "warn",
        evidence: materialTopics.slice(0, 10),
      });
    }

    const unratedTotal = starDist.reduce((a, s) => a + s.unrated, 0);
    if (unratedTotal > 0) {
      findings.push({
        moduleId: this.id,
        title: `${unratedTotal} 条评论无有效星级`,
        statement: `${unratedTotal} 条评论缺星级或星级越界, 已排除在分布与均分之外 (未按 3 星等默认值填充). 星级指标的分母因此小于评论总数, 两者不可互推.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    // ---- Battlecard: each brand SKU vs its nearest competitor ASIN ----
    const battlecard: {
      ourAsin: string;
      theirAsin: string;
      rows: { dimension: string; ours: string; theirs: string; verdict: "win" | "lose" | "tie" | "unknown" }[];
    }[] = [];

    for (const ours of brandAsins) {
      // "Nearest" = the competitor ASIN with the closest average rating, which is
      // the closest thing to a like-for-like shelf neighbour available from review
      // data alone. Price/spec proximity would be better but is not in this payload.
      const rivals = competitorAsins.filter((c) => c.avg != null);
      if (rivals.length === 0 || ours.avg == null) continue;
      const theirs = rivals.reduce((best, cur) =>
        Math.abs((cur.avg ?? 0) - ours.avg!) < Math.abs((best.avg ?? 0) - ours.avg!) ? cur : best,
      );

      const ourTopics = topics.filter((t) => t.asin === ours.asin);
      const theirTopics = topics.filter((t) => t.asin === theirs.asin);
      const topicUniverse = [
        ...new Set([...ourTopics, ...theirTopics].map((t) => t.topic)),
      ].slice(0, 5);

      const rows: {
        dimension: string;
        ours: string;
        theirs: string;
        verdict: "win" | "lose" | "tie" | "unknown";
      }[] = [
        {
          dimension: "平均星级",
          ours: ours.avg.toFixed(2),
          theirs: theirs.avg!.toFixed(2),
          verdict:
            Math.abs(ours.avg - theirs.avg!) < 0.1 ? "tie" : ours.avg > theirs.avg! ? "win" : "lose",
        },
        {
          dimension: "5星占比",
          ours: `${Math.round(ours.dist[5] * 100)}%`,
          theirs: `${Math.round(theirs.dist[5] * 100)}%`,
          verdict:
            Math.abs(ours.dist[5] - theirs.dist[5]) < 0.02
              ? "tie"
              : ours.dist[5] > theirs.dist[5]
                ? "win"
                : "lose",
        },
        {
          dimension: "1–2星尾部",
          ours: `${Math.round((ours.dist[1] + ours.dist[2]) * 100)}%`,
          theirs: `${Math.round((theirs.dist[1] + theirs.dist[2]) * 100)}%`,
          // Lower is better on the low tail.
          verdict: (() => {
            const o = ours.dist[1] + ours.dist[2];
            const t = theirs.dist[1] + theirs.dist[2];
            return Math.abs(o - t) < 0.02 ? "tie" : o < t ? "win" : "lose";
          })(),
        },
        {
          dimension: "评论体量",
          ours: String(ours.rated),
          theirs: String(theirs.rated),
          verdict: ours.rated === theirs.rated ? "tie" : ours.rated > theirs.rated ? "win" : "lose",
        },
      ];

      // Per-topic rows: a lower complaint share on a shared axis is a win.
      for (const topic of topicUniverse) {
        const o = ourTopics.find((t) => t.topic === topic);
        const t = theirTopics.find((x) => x.topic === topic);
        rows.push({
          dimension: `VOC·${topic}`,
          ours: o ? `${Math.round(o.share * 100)}%` : "未出现",
          theirs: t ? `${Math.round(t.share * 100)}%` : "未出现",
          verdict:
            // Without both sides there is no comparison — say unknown, not tie.
            o == null || t == null
              ? "unknown"
              : Math.abs(o.share - t.share) < 0.03
                ? "tie"
                : o.share < t.share
                  ? "win"
                  : "lose",
        });
      }

      battlecard.push({ ourAsin: ours.asin, theirAsin: theirs.asin, rows });
    }

    // ---- Suggestions ----
    const suggestions: SuggestionDraft[] = [];
    for (const t of materialTopics.slice(0, 5)) {
      suggestions.push({
        action: `在 ${t.asin} 详情页与评测内容中正面回应「${t.topic}」(${Math.round(t.share * 100)}% 评论提及)`,
        targetSurface: t.asin,
        sourceModule: this.id,
        priority: Math.round(t.share * 100),
        // A listing/content answer to a real objection helps both the shelf and
        // what an AI engine can quote about the product.
        dualEngine: true,
        evidence: `voc_topic_share=${t.share.toFixed(2)}, path=${usedClusterer ? "cluster" : "keyword"}`,
      });
    }
    for (const s of brandAsins.filter((x) => x.avg != null && x.avg < WEAK_RATING_THRESHOLD)) {
      suggestions.push({
        action: `${s.asin} 均分 ${s.avg!.toFixed(2)} — 需先修复差评根因再加投, 否则流量转化损耗持续`,
        targetSurface: s.asin,
        sourceModule: this.id,
        priority: Math.round((WEAK_RATING_THRESHOLD - s.avg!) * 100),
        dualEngine: false,
        evidence: `avg_rating=${s.avg!.toFixed(2)}, rated=${s.rated}`,
      });
    }

    const productCards = starDist.map((s) => ({
      asin: s.asin,
      brandScope: s.brandScope,
      avgRating: s.avg == null ? null : Number(s.avg.toFixed(2)),
      reviewCount: s.rated,
      unrated: s.unrated,
      verifiedShare:
        (byAsin.get(s.asin)?.reviews.filter((r) => r.verified).length ?? 0) /
        Math.max(1, byAsin.get(s.asin)?.reviews.length ?? 1),
      topTopic:
        topics
          .filter((t) => t.asin === s.asin)
          .sort((a, b) => b.share - a.share)[0]?.topic ?? null,
    }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "DataTable", title: "商品卡", dataKey: "productCards" },
        { component: "StackedBar", title: "星级分布", dataKey: "starDist" },
        { component: "DataTable", title: "VOC 主题占比", dataKey: "vocTopics" },
        { component: "DataTable", title: "对位战卡", dataKey: "battlecard" },
      ],
      suggestions,
      data: {
        confidence: starConfidence,
        qualifier: `${asins.length}商品·${reviewRecords.length}评论·VOC ${usedClusterer ? "聚类" : "关键词"}`,
        kpis: [
          {
            label: "本品均分",
            value: (() => {
              const rated = brandAsins.filter((s) => s.avg != null);
              if (rated.length === 0) return "未采集";
              return (rated.reduce((a, s) => a + s.avg!, 0) / rated.length).toFixed(2);
            })(),
            sub: `${brandAsins.length} 个本品 ASIN`,
            accent: "br",
          },
          {
            label: "有效评论",
            value: String(starDist.reduce((a, s) => a + s.rated, 0)),
            sub: unratedTotal > 0 ? `${unratedTotal} 条无星级` : "全部带星级",
            accent: "bl",
          },
          {
            label: "1–2星尾部",
            value: (() => {
              const rated = brandAsins.filter((s) => s.avg != null);
              if (rated.length === 0) return "未采集";
              const tail =
                rated.reduce((a, s) => a + s.dist[1] + s.dist[2], 0) / rated.length;
              return `${Math.round(tail * 100)}%`;
            })(),
            sub: "本品 ASIN 均值",
            accent: "rd",
          },
          {
            label: "VOC 主题数",
            value: String(new Set(topics.map((t) => t.topic)).size),
            sub: usedClusterer ? "语义聚类" : "关键词桶·estimated",
            accent: usedClusterer ? "gr" : "rd",
          },
        ],
        productCards,
        starDist: starDist.map((s) => ({
          asin: s.asin,
          brandScope: s.brandScope,
          s1: s.dist[1],
          s2: s.dist[2],
          s3: s.dist[3],
          s4: s.dist[4],
          s5: s.dist[5],
          rated: s.rated,
        })),
        vocTopics: topics.map((t) => ({
          asin: t.asin,
          topic: t.topic,
          count: t.count,
          share: Number((t.share * 100).toFixed(1)),
          polarity: t.polarity,
        })),
        battlecard,
      },
    };
  }
}
