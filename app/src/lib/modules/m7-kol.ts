import type { AnalysisModule, ModuleResult, RunContext, SuggestionDraft } from "./base";
import { notCollected } from "./base";
import { kolConcentration } from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M7 · 达人与社区腿 (03_Data_Workflow §4).
 *
 * Answers "who is actually carrying the brand on video, and which communities
 * talk about the category without ever naming us".
 *
 * The distinction from M13 matters: M13 reads the surfaces an *AI engine* chose
 * to cite, so it measures which platforms already influence the answer. M7 reads
 * the platforms directly, so it measures the supply side — how many creators
 * exist, how lopsided their reach is, and which subreddits are live category
 * venues the brand is absent from. A brand can look fine in M13 (YouTube gets
 * cited) and still be one creator away from losing its whole video presence,
 * which is exactly what `kol_concentration` exists to expose.
 */

/** One YouTube video as it arrives from a `youtube` collector. */
export interface YoutubePayload {
  creator: string;
  /** Lifetime view count. Absent ⇒ the video cannot enter the concentration base. */
  views: number | null;
  title: string;
  url?: string;
  /** Whether the brand is named in the video's title/description/transcript. */
  brandMentioned: boolean;
}

/** One Reddit thread as it arrives from a `reddit` collector. */
export interface RedditPayload {
  /** Subreddit handle, e.g. "r/hometheater". */
  subreddit: string;
  title: string;
  url?: string;
  /** Whether the brand is named anywhere in the thread. */
  brandMentioned: boolean;
  /** Comment/upvote volume, when the collector captured it. */
  comments?: number | null;
}

/**
 * Above this share, one creator's views dominate the brand's video footprint.
 *
 * 0.5 is the point at which a single channel carries more reach than everyone
 * else combined — losing that relationship (a pivot, a rate hike, a takedown)
 * halves the brand's video presence in one move. Below it, no single loss is
 * structural.
 */
export const SINGLE_CREATOR_RISK_THRESHOLD = 0.5;

/** Normalise a subreddit handle so "hometheater" and "r/HomeTheater" agree. */
function normalizeSubreddit(raw: string): string {
  const s = raw.trim().replace(/^\/?r\//i, "");
  return `r/${s}`;
}

interface CreatorStat {
  creator: string;
  views: number;
  videos: number;
  brandMentioned: boolean;
  refs: string[];
  /** True when every one of this creator's videos lacked a view count. */
  viewsUnknown: boolean;
}

interface CommunityStat {
  name: string;
  threads: number;
  brandMentioned: boolean;
  refs: string[];
}

export class M7KolModule implements AnalysisModule {
  readonly id = "m7";
  readonly name = "达人与社区腿";
  readonly requires = ["youtube"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const ytRecords = ctx.rawRecords.filter((r) => r.sourceType === "youtube");
    const redditRecords = ctx.rawRecords.filter((r) => r.sourceType === "reddit");

    if (ytRecords.length === 0) {
      return notCollected(
        this.id,
        "未采集达人视频记录 (source_type=youtube), M7 达人集中度与创作者覆盖不可计算",
      );
    }

    // A census of what was collected — measured. Sample runs are relabelled by
    // the demo orchestrator, same as M5.
    const confidence: ConfidenceLabel = "measured";

    // ---- Creator aggregation ----
    const byCreator = new Map<string, CreatorStat>();
    for (const r of ytRecords) {
      const p = r.payload as YoutubePayload;
      const creator = (p.creator ?? "").trim() || "(未署名频道)";
      const e = byCreator.get(creator) ?? {
        creator,
        views: 0,
        videos: 0,
        brandMentioned: false,
        refs: [],
        viewsUnknown: true,
      };
      e.videos++;
      if (typeof p.views === "number" && Number.isFinite(p.views)) {
        e.views += Math.max(0, p.views);
        e.viewsUnknown = false;
      }
      if (p.brandMentioned) e.brandMentioned = true;
      e.refs.push(r.id);
      byCreator.set(creator, e);
    }

    const creators = [...byCreator.values()].sort(
      (a, b) => b.views - a.views || a.creator.localeCompare(b.creator),
    );

    // Concentration is computed over creators whose views are actually known.
    // Including a creator at 0 views because the collector missed the number
    // would inflate Top1's share and manufacture a risk finding.
    const measurable = creators.filter((c) => !c.viewsUnknown);
    const concentration = kolConcentration(measurable.map((c) => c.views));
    const unknownViewCreators = creators.length - measurable.length;

    const metrics: MetricDraft[] = [];

    metrics.push({
      moduleId: this.id,
      key: "kol_concentration",
      dims: { brand: config.brand.name, scope: "brand_video_views" },
      value: concentration,
      confidenceLabel: confidence,
      sourceRefs: measurable.flatMap((c) => c.refs),
      notCollected: concentration == null,
      notCollectedReason:
        concentration == null
          ? "所有达人视频均缺播放量, 集中度无分母 — 不以 0 代替"
          : undefined,
    });

    // Per-creator views. dims keep creators separate: a creator total and the
    // brand-wide total are different populations and must never be summed here.
    for (const c of creators) {
      metrics.push({
        moduleId: this.id,
        key: "creator_views",
        dims: { creator: c.creator },
        value: c.viewsUnknown ? null : c.views,
        confidenceLabel: confidence,
        sourceRefs: c.refs,
        notCollected: c.viewsUnknown,
        notCollectedReason: c.viewsUnknown
          ? `${c.creator} 的 ${c.videos} 条视频均无播放量数据`
          : undefined,
      });
    }

    // ---- Community aggregation ----
    const byCommunity = new Map<string, CommunityStat>();
    for (const r of redditRecords) {
      const p = r.payload as RedditPayload;
      const name = normalizeSubreddit(p.subreddit ?? "");
      if (name === "r/") continue;
      const e = byCommunity.get(name) ?? {
        name,
        threads: 0,
        brandMentioned: false,
        refs: [],
      };
      e.threads++;
      if (p.brandMentioned) e.brandMentioned = true;
      e.refs.push(r.id);
      byCommunity.set(name, e);
    }

    const communities = [...byCommunity.values()].sort(
      (a, b) => b.threads - a.threads || a.name.localeCompare(b.name),
    );

    for (const c of communities) {
      metrics.push({
        moduleId: this.id,
        key: "community_thread_count",
        dims: { subreddit: c.name },
        value: c.threads,
        confidenceLabel: confidence,
        sourceRefs: c.refs,
      });
    }

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const top = measurable[0];
    const totalKnownViews = measurable.reduce((a, c) => a + c.views, 0);

    if (concentration != null && top) {
      const risky = concentration > SINGLE_CREATOR_RISK_THRESHOLD;
      findings.push({
        moduleId: this.id,
        title: risky ? "单达人依赖风险" : "达人结构分散",
        statement: risky
          ? `${top.creator} 一人贡献 ${Math.round(concentration * 100)}% 的品牌视频播放量 (${top.views.toLocaleString()}/${totalKnownViews.toLocaleString()}, 共 ${measurable.length} 位达人). 品牌的视频存在感实质挂在一个频道上 — 该频道转向、涨价或下架任一条视频, 可见度即刻腰斩. 这不是内容质量问题, 是结构脆弱性.`
          : `Top1 达人 ${top.creator} 占播放量 ${Math.round(concentration * 100)}% (阈值 ${Math.round(SINGLE_CREATOR_RISK_THRESHOLD * 100)}%), ${measurable.length} 位达人分担品牌视频声量. 单点流失不构成结构风险.`,
        confidenceLabel: confidence,
        severity: risky ? "critical" : "info",
        evidence: [
          {
            concentration,
            topCreator: top.creator,
            topViews: top.views,
            creatorCount: measurable.length,
          },
        ],
      });
    }

    if (unknownViewCreators > 0) {
      findings.push({
        moduleId: this.id,
        title: `${unknownViewCreators} 位达人缺播放量`,
        statement: `${unknownViewCreators}/${creators.length} 位达人的视频未采到播放量, 已排除在集中度分母外 (未按 0 计入, 否则会虚高 Top1 占比). 集中度按 ${measurable.length} 位可测达人计算, 与全量口径不同.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    // 只谈品类不谈品牌的社区 — the supply-side gap M13 cannot see, because a
    // community the AI never cited still shapes the buyers who read it.
    const silentCommunities = communities.filter((c) => !c.brandMentioned);
    if (silentCommunities.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "讨论品类但从不提品牌的社区",
        statement: `${silentCommunities
          .map((c) => `${c.name}(${c.threads}帖)`)
          .join("、")} 有活跃的 ${config.category.name} 讨论, 但抓取到的帖子里没有一条提到 ${config.brand.name}. 这些场里买家正在互相定型选购标准, 品牌不在场 — 缺的是真实答疑与达人覆盖, 不是再发一版官方内容.`,
        confidenceLabel: confidence,
        severity: "warn",
        evidence: silentCommunities.map((c) => ({ name: c.name, threads: c.threads })),
      });
    }

    if (redditRecords.length === 0) {
      findings.push({
        moduleId: this.id,
        title: "社区腿未采集",
        statement: `本轮仅采到达人视频, 无社区帖 (source_type=reddit). 社区讨论指标不可计算 — 达人结论不能外推到社区腿.`,
        confidenceLabel: "estimated",
        severity: "info",
      });
    }

    // ---- Suggestions ----
    const suggestions: SuggestionDraft[] = [];

    if (concentration != null && concentration > SINGLE_CREATOR_RISK_THRESHOLD && top) {
      suggestions.push({
        action: `分散达人组合: 当前 ${Math.round(concentration * 100)}% 播放量集中在 ${top.creator}, 需再签 2–3 位同量级中腰部达人对冲单点风险`,
        targetSurface: "youtube.com",
        sourceModule: this.id,
        // Priority scales with how lopsided the dependency is.
        priority: Math.round(concentration * 100),
        // Creator videos rarely transfer authority to the brand's own ranking —
        // this is a GEO/awareness lever, not a dual-engine one.
        dualEngine: false,
        evidence: `kol_concentration=${concentration.toFixed(2)}, top1=${top.views}`,
      });
    }

    for (const c of silentCommunities.slice(0, 5)) {
      suggestions.push({
        action: `进入 ${c.name} 参与真实答疑 (${c.threads} 条品类帖, 零品牌提及)`,
        targetSurface: c.name,
        sourceModule: this.id,
        priority: c.threads,
        dualEngine: false,
        evidence: `threads=${c.threads}, brand_mentioned=false`,
      });
    }

    const brandVideoCount = ytRecords.filter(
      (r) => (r.payload as YoutubePayload).brandMentioned,
    ).length;

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "BarChart", title: "达人播放量分布", dataKey: "creatorChart" },
        { component: "DataTable", title: "达人明细", dataKey: "creators" },
        { component: "DataTable", title: "社区讨论分布", dataKey: "communities" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${creators.length}达人·${ytRecords.length}视频·${communities.length}社区`,
        kpis: [
          {
            label: "达人集中度",
            value: concentration == null ? "未采集" : `${Math.round(concentration * 100)}%`,
            sub: top ? `Top1 ${top.creator}` : "无可测达人",
            accent: concentration != null && concentration > SINGLE_CREATOR_RISK_THRESHOLD ? "rd" : "gr",
          },
          {
            label: "覆盖达人数",
            value: String(creators.length),
            sub: unknownViewCreators > 0 ? `${unknownViewCreators} 位缺播放量` : "均有播放量",
            accent: "br",
          },
          {
            label: "提及品牌视频",
            value: `${brandVideoCount}/${ytRecords.length}`,
            sub: "含品牌名的视频占比",
            accent: "bl",
          },
          {
            label: "零提及社区",
            value: communities.length === 0 ? "未采集" : `${silentCommunities.length}/${communities.length}`,
            sub: "讨论品类但不提品牌",
            accent: "rd",
          },
        ],
        creators: creators.map((c) => ({
          creator: c.creator,
          views: c.viewsUnknown ? null : c.views,
          videos: c.videos,
          brandMentioned: c.brandMentioned,
        })),
        creatorChart: measurable.slice(0, 12).map((c) => ({
          label: c.creator,
          value: c.views,
        })),
        communities: communities.map((c) => ({
          name: c.name,
          threads: c.threads,
          brandMentioned: c.brandMentioned,
        })),
        concentration,
      },
    };
  }
}
