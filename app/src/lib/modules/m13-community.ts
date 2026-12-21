import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { toAnnotations } from "./m1-geo";
import { validAnswers } from "./metrics";
import { normalizeDomain } from "./m4-sources";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M13 · 社区 & 视频 surface (03_Data_Workflow §4).
 *
 * Separated from M4 because community citations imply a different remedy:
 * owned content cannot be published into r/hometheater, so a community-heavy
 * evidence base means the brand must earn consensus (answering real threads,
 * seeding creator coverage) rather than shipping another landing page.
 */

export type CommunitySurfaceType = "community" | "video";

/**
 * Baseline surfaces that count as community/video regardless of config, so a
 * thin `channels` block cannot make the whole module silently return nothing.
 * config.channels entries are merged on top of these.
 */
const BASELINE_COMMUNITY: Readonly<Record<string, CommunitySurfaceType>> = {
  "reddit.com": "community",
  "quora.com": "community",
  "stackexchange.com": "community",
  "youtube.com": "video",
};

/**
 * config.channels.communities mixes domains ("avsforum.com") with subreddit
 * handles ("r/4kTV"). Handles are not domains and can never match a citedDomain,
 * so they are dropped here rather than normalized into something bogus.
 */
function isDomainLike(entry: string): boolean {
  return entry.includes(".") && !entry.startsWith("r/");
}

function buildSurfaceMap(
  communities: string[],
  videoPlatforms: string[],
): Map<string, CommunitySurfaceType> {
  const map = new Map<string, CommunitySurfaceType>(Object.entries(BASELINE_COMMUNITY));
  for (const c of communities) {
    if (isDomainLike(c)) map.set(normalizeDomain(c), "community");
  }
  // Video wins on conflict: youtube.com is listed as a community baseline but is
  // configured as a video platform, and the production remedy is creator-shaped.
  for (const v of videoPlatforms) {
    if (isDomainLike(v)) map.set(normalizeDomain(v), "video");
  }
  return map;
}

/** Resolve a cited domain to a configured surface, allowing subdomain rollup. */
function surfaceOf(
  domain: string,
  map: Map<string, CommunitySurfaceType>,
): { platform: string; type: CommunitySurfaceType } | null {
  const dom = normalizeDomain(domain);
  const direct = map.get(dom);
  if (direct) return { platform: dom, type: direct };
  for (const [key, type] of map) {
    if (dom.endsWith(`.${key}`)) return { platform: key, type };
  }
  return null;
}

interface PlatformStat {
  platform: string;
  type: CommunitySurfaceType;
  citations: number;
  brandPresent: boolean;
  refs: string[];
}

/** Above this share, community consensus outweighs owned content as the lever. */
const COMMUNITY_DOMINANCE_THRESHOLD = 0.25;

export class M13CommunityModule implements AnalysisModule {
  readonly id = "m13";
  readonly name = "社区 & 视频 surface";
  readonly requires = ["m1"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const aiRecords = ctx.rawRecords.filter((r) => r.sourceType === "ai_answer");
    if (aiRecords.length === 0) {
      return notCollected(this.id, "缺少 AI 回答数据, 无法还原社区/视频 surface");
    }

    const { rows } = toAnnotations(aiRecords);
    const valid = validAnswers(rows);
    const citing = valid.filter((r) => r.citedDomains.length > 0);
    if (citing.length === 0) {
      return notCollected(this.id, "AI 回答中没有任何引用来源, 社区/视频 surface 不可还原");
    }

    const m1 = ctx.upstream.get("m1");
    const confidence: ConfidenceLabel =
      (m1?.data?.confidence as ConfidenceLabel | undefined) ?? "estimated";

    const surfaceMap = buildSurfaceMap(
      config.channels.communities,
      config.channels.video_platforms,
    );

    const byPlatform = new Map<string, PlatformStat>();
    let totalCitations = 0;
    let communityCitations = 0;

    for (const r of citing) {
      // 多URL只记一次 within a single answer, same convention as M4.
      const uniqueInAnswer = new Set(r.citedDomains.map(normalizeDomain));
      for (const dom of uniqueInAnswer) {
        totalCitations++;
        const surface = surfaceOf(dom, surfaceMap);
        if (!surface) continue; // editorial / retail / owned domains are M4's job
        communityCitations++;
        const e = byPlatform.get(surface.platform) ?? {
          platform: surface.platform,
          type: surface.type,
          citations: 0,
          brandPresent: false,
          refs: [],
        };
        e.citations++;
        if (r.mentioned) e.brandPresent = true;
        if (r.rawRecordId) e.refs.push(r.rawRecordId);
        byPlatform.set(surface.platform, e);
      }
    }

    if (byPlatform.size === 0) {
      // No community citation is a finding about M4's mix, not a M13 measurement:
      // reporting community_share = 0 here would read as "we checked and it's zero"
      // for platforms that were never in the evidence set at all.
      return notCollected(
        this.id,
        "本轮 AI 引用中未出现任何社区/视频 surface, 无法评估社区腿",
      );
    }

    const platforms = [...byPlatform.values()].sort(
      (a, b) => b.citations - a.citations || a.platform.localeCompare(b.platform),
    );
    const communityShare = communityCitations / totalCitations;
    const absent = platforms.filter((p) => !p.brandPresent && p.citations > 0);
    const allRefs = valid.map((r) => r.rawRecordId!).filter(Boolean);

    const metrics: MetricDraft[] = [];
    for (const p of platforms) {
      metrics.push({
        moduleId: this.id,
        key: "community_citation_count",
        // platform + surface_type in dims: a video count and a forum count are
        // different remedies and must never be collapsed into one total.
        dims: { platform: p.platform, surface_type: p.type },
        value: p.citations,
        confidenceLabel: confidence,
        sourceRefs: p.refs,
      });
    }

    metrics.push({
      moduleId: this.id,
      key: "community_share",
      dims: { scope: "all_citations" },
      value: communityShare,
      confidenceLabel: confidence,
      sourceRefs: allRefs,
    });

    metrics.push({
      moduleId: this.id,
      key: "brand_absent_community_count",
      dims: { brand: config.brand.name, scope: "community_surfaces" },
      value: absent.length,
      confidenceLabel: confidence,
      sourceRefs: absent.flatMap((p) => p.refs),
    });

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const leansCommunity = communityShare > COMMUNITY_DOMINANCE_THRESHOLD;
    findings.push({
      moduleId: this.id,
      title: leansCommunity ? "AI 依赖社区共识形成推荐" : "社区权重有限",
      statement: leansCommunity
        ? `${Math.round(communityShare * 100)}% 的引用来自社区/视频 surface (阈值 ${Math.round(COMMUNITY_DOMINANCE_THRESHOLD * 100)}%). 本品类 AI 更信真人共识而非品牌自述 — UGC/社区存在感的边际收益高于再产一版自有内容, 应以真实答疑与达人覆盖为主抓手.`
        : `社区/视频引用占比 ${Math.round(communityShare * 100)}%, 低于 ${Math.round(COMMUNITY_DOMINANCE_THRESHOLD * 100)}% 阈值. AI 主要依据编辑型信源, 社区作为补充腿而非主战场.`,
      confidenceLabel: confidence,
      severity: leansCommunity ? "warn" : "info",
      evidence: platforms.map((p) => ({
        platform: p.platform,
        citations: p.citations,
        type: p.type,
      })),
    });

    if (absent.length > 0) {
      findings.push({
        moduleId: this.id,
        title: "被引用但主品缺席的社区",
        statement: `${absent.map((p) => `${p.platform}(${p.citations}次)`).join("、")} 被 AI 引用为证据, 但这些引用所在的回答从未提到 ${config.brand.name} — 竞品在这些场里被讨论, 主品不在场.`,
        confidenceLabel: confidence,
        severity: "warn",
        evidence: absent.map((p) => ({ platform: p.platform, citations: p.citations })),
      });
    }

    // ---- 本周可切入清单 ----
    const actionable = absent.map((p) => ({
      platform: p.platform,
      type: p.type,
      citations: p.citations,
      action:
        p.type === "video"
          ? `在 ${p.platform} 布局场景化实测视频 (被引用 ${p.citations} 次, 主品缺席)`
          : `在 ${p.platform} 参与真实答疑并沉淀可被引用的原声 (被引用 ${p.citations} 次, 主品缺席)`,
    }));

    const suggestions = actionable.map((a) => ({
      action: a.action,
      targetSurface: a.platform,
      sourceModule: this.id,
      priority: a.citations,
      // Community threads and video pages rarely transfer authority to the
      // brand's own Google ranking — this is a GEO-only lever, not dual-engine.
      dualEngine: false,
      evidence: `surface_type=${a.type}, citations=${a.citations}, brand_present=false`,
    }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "BarChart", title: "社区/视频引用分布", dataKey: "platforms" },
        { component: "DataTable", title: "本周可切入清单", dataKey: "actionable" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${platforms.length}个社区/视频 surface`,
        platforms: platforms.map((p) => ({
          platform: p.platform,
          citations: p.citations,
          brandPresent: p.brandPresent,
          type: p.type,
        })),
        communityShare,
        actionable,
      },
    };
  }
}
