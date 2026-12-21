import type { AnalysisModule, ModuleResult, RunContext } from "./base";
import { notCollected } from "./base";
import { toAnnotations } from "./m1-geo";
import { validAnswers } from "./metrics";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M4 · 信源结构分析 (03_Data_Workflow §4).
 *
 * The question this module answers is *what kind of evidence AI trusts* for the
 * category. Two brands with the same mention rate can have completely different
 * remediation paths: one loses to 垂直评测 authority, the other to 社交社区
 * consensus. Buying the wrong kind of content is the most expensive GEO mistake,
 * so the source-type mix is diagnosed before any content prescription is written.
 */

export type SourceType =
  | "垂直评测"
  | "顶级媒体"
  | "社交社区"
  | "品牌基建"
  | "电商渠道"
  | "其他";

/**
 * Static classification table. Deliberately a hand-curated allowlist rather than
 * a heuristic: a wrong source_type silently redirects budget, so an unrecognised
 * domain must fall through to 其他 and be visible as unclassified, never guessed.
 *
 * Keys are registrable domains with `www.` stripped; matching also accepts
 * subdomains (see `classifyDomain`).
 */
const SOURCE_TYPE_TABLE: Readonly<Record<string, SourceType>> = {
  // 垂直评测 — category-specialist test labs and enthusiast reference sites.
  "rtings.com": "垂直评测",
  "avsforum.com": "垂直评测",
  "displayninja.com": "垂直评测",
  "displayspecifications.com": "垂直评测",
  "flatpanelshd.com": "垂直评测",
  "hdtvtest.co.uk": "垂直评测",
  "soundandvision.com": "垂直评测",
  "projectorcentral.com": "垂直评测",
  "audiosciencereview.com": "垂直评测",
  "notebookcheck.net": "垂直评测",
  "tomshardware.com": "垂直评测",
  "anandtech.com": "垂直评测",

  // 顶级媒体 — general-audience outlets with editorial recommendation authority.
  "cnet.com": "顶级媒体",
  "wirecutter.com": "顶级媒体",
  "nytimes.com": "顶级媒体",
  "tomsguide.com": "顶级媒体",
  "theverge.com": "顶级媒体",
  "techradar.com": "顶级媒体",
  "engadget.com": "顶级媒体",
  "pcmag.com": "顶级媒体",
  "wired.com": "顶级媒体",
  "digitaltrends.com": "顶级媒体",
  "forbes.com": "顶级媒体",
  "businessinsider.com": "顶级媒体",
  "reviewed.com": "顶级媒体",
  "gizmodo.com": "顶级媒体",
  "washingtonpost.com": "顶级媒体",
  "usatoday.com": "顶级媒体",

  // 社交社区 — UGC surfaces where consensus, not editorial authority, is the signal.
  "reddit.com": "社交社区",
  "quora.com": "社交社区",
  "youtube.com": "社交社区",
  "twitter.com": "社交社区",
  "x.com": "社交社区",
  "tiktok.com": "社交社区",
  "instagram.com": "社交社区",
  "facebook.com": "社交社区",
  "stackexchange.com": "社交社区",
  "medium.com": "社交社区",

  // 电商渠道 — retail listings; citations here mean AI is reading PDP/review data.
  "amazon.com": "电商渠道",
  "bestbuy.com": "电商渠道",
  "walmart.com": "电商渠道",
  "target.com": "电商渠道",
  "costco.com": "电商渠道",
  "newegg.com": "电商渠道",
  "bhphotovideo.com": "电商渠道",
  "ebay.com": "电商渠道",
  "samsclub.com": "电商渠道",
};

/** All source types, in the order the doughnut should read. */
const SOURCE_TYPE_ORDER: readonly SourceType[] = [
  "垂直评测",
  "顶级媒体",
  "社交社区",
  "品牌基建",
  "电商渠道",
  "其他",
];

export function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^www\./, "");
}

/**
 * 品牌基建 wins over the static table: a brand or competitor domain that also
 * appears as a media outlet (e.g. a vendor newsroom) is still owned real estate,
 * and counting it as editorial coverage would overstate third-party validation.
 */
export function classifyDomain(domain: string, brandInfraDomains: Set<string>): SourceType {
  const dom = normalizeDomain(domain);
  if (matchesDomainSet(dom, brandInfraDomains)) return "品牌基建";

  const exact = SOURCE_TYPE_TABLE[dom];
  if (exact) return exact;

  // Subdomain rollup: news.samsung.com → samsung.com. Only exact suffix matches
  // count, so "notamazon.com" cannot borrow amazon.com's classification.
  for (const [key, type] of Object.entries(SOURCE_TYPE_TABLE)) {
    if (dom.endsWith(`.${key}`)) return type;
  }

  return "其他";
}

function matchesDomainSet(dom: string, set: Set<string>): boolean {
  if (set.has(dom)) return true;
  for (const d of set) {
    if (dom.endsWith(`.${d}`)) return true;
  }
  return false;
}

interface DomainStat {
  domain: string;
  citations: number;
  type: SourceType;
  /** True when at least one answer citing this domain also mentioned the brand. */
  brandPresent: boolean;
  refs: string[];
}

export class M4SourcesModule implements AnalysisModule {
  readonly id = "m4";
  readonly name = "信源结构分析";
  readonly requires = ["m1"];

  analyze(ctx: RunContext): ModuleResult {
    const { config } = ctx;
    const aiRecords = ctx.rawRecords.filter((r) => r.sourceType === "ai_answer");
    if (aiRecords.length === 0) {
      return notCollected(this.id, "缺少 AI 回答数据, 无法还原信源结构");
    }

    const { rows } = toAnnotations(aiRecords);
    const valid = validAnswers(rows);
    if (valid.length === 0) {
      return notCollected(this.id, "AI 回答已采集但标注为空, 无法还原信源结构");
    }

    const officialDomains = new Set(config.brand.official_domains.map(normalizeDomain));
    const brandInfra = new Set([
      ...officialDomains,
      ...config.competitors.flatMap((c) => c.domains.map(normalizeDomain)),
    ]);

    const citing = valid.filter((r) => r.citedDomains.length > 0);
    if (citing.length === 0) {
      // Zero citations across a collected corpus is a real absence of evidence,
      // not a measured zero-share structure — refuse to draw an empty doughnut.
      return notCollected(this.id, "AI 回答中没有任何引用来源, 信源结构不可还原");
    }

    const m1 = ctx.upstream.get("m1");
    const confidence: ConfidenceLabel =
      (m1?.data?.confidence as ConfidenceLabel | undefined) ?? "estimated";

    // ---- Per-domain aggregation ----
    const byDomain = new Map<string, DomainStat>();
    for (const r of citing) {
      // Multiple URLs on the same domain in one answer count once, matching the
      // official_cite_rate convention in 07_Appendix (多URL只记一次).
      const uniqueInAnswer = new Set(r.citedDomains.map(normalizeDomain));
      for (const dom of uniqueInAnswer) {
        const e = byDomain.get(dom) ?? {
          domain: dom,
          citations: 0,
          type: classifyDomain(dom, brandInfra),
          brandPresent: false,
          refs: [],
        };
        e.citations++;
        if (r.mentioned) e.brandPresent = true;
        if (r.rawRecordId) e.refs.push(r.rawRecordId);
        byDomain.set(dom, e);
      }
    }

    const domains = [...byDomain.values()].sort(
      (a, b) => b.citations - a.citations || a.domain.localeCompare(b.domain),
    );
    const totalCitations = domains.reduce((sum, d) => sum + d.citations, 0);

    // ---- 官网承接: does the evidence chain ever reach the brand's own site? ----
    const officialAnswers = valid.filter((r) =>
      r.citedDomains.some((d) => matchesDomainSet(normalizeDomain(d), officialDomains)),
    );
    const officialEvidenceRate = officialAnswers.length / valid.length;

    const allRefs = valid.map((r) => r.rawRecordId!).filter(Boolean);
    const metrics: MetricDraft[] = [];

    // ---- source_type_share ----
    const typeShare = SOURCE_TYPE_ORDER.map((type) => {
      const members = domains.filter((d) => d.type === type);
      const citations = members.reduce((sum, d) => sum + d.citations, 0);
      return { type, citations, share: citations / totalCitations, members };
    });

    for (const t of typeShare) {
      // A type with no citations has no raw record to point at. Emitting share=0
      // with empty source_refs would be an unbacked number (validator P1), so the
      // absence is declared rather than measured.
      if (t.citations === 0) {
        metrics.push({
          moduleId: this.id,
          key: "source_type_share",
          dims: { source_type: t.type, scope: "all_citations" },
          confidenceLabel: confidence,
          sourceRefs: [],
          notCollected: true,
          notCollectedReason: `本轮引用中未出现${t.type}类信源`,
        });
        continue;
      }
      metrics.push({
        moduleId: this.id,
        key: "source_type_share",
        // source_type in dims keeps each slice its own basis — P2 blocks summing
        // a share against a raw citation count.
        dims: { source_type: t.type, scope: "all_citations" },
        value: t.share,
        confidenceLabel: confidence,
        sourceRefs: t.members.flatMap((m) => m.refs),
      });
    }

    // ---- top_platform_citations ----
    for (const d of domains.slice(0, 20)) {
      metrics.push({
        moduleId: this.id,
        key: "top_platform_citations",
        dims: { domain: d.domain, source_type: d.type },
        value: d.citations,
        confidenceLabel: confidence,
        sourceRefs: d.refs,
      });
    }

    metrics.push({
      moduleId: this.id,
      key: "official_evidence_rate",
      dims: { brand: config.brand.name, scope: "all_answers" },
      value: officialEvidenceRate,
      confidenceLabel: confidence,
      sourceRefs: allRefs,
    });

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const dominant = [...typeShare].sort((a, b) => b.share - a.share)[0];
    findings.push({
      moduleId: this.id,
      title: `AI 证据基座以「${dominant.type}」为主`,
      statement: `${totalCitations} 次引用中 ${Math.round(dominant.share * 100)}% 来自${dominant.type}. AI 在本品类主要依据${dominant.type}形成推荐, 内容投放应优先对齐该类信源的形态与评测口径, 而非平均分配到全渠道.`,
      confidenceLabel: confidence,
      severity: "info",
      evidence: typeShare
        .filter((t) => t.citations > 0)
        .map((t) => ({ source_type: t.type, citations: t.citations, share: t.share })),
    });

    if (officialEvidenceRate === 0) {
      findings.push({
        moduleId: this.id,
        title: "官网未进入证据链",
        statement: `${valid.length} 条回答中官网 (${config.brand.official_domains.join(", ")}) 引用次数为 0 — AI 组织答案时从未抵达品牌自有站点. 品牌对自身叙述的控制权完全让渡给第三方信源, 官网改版与卖点更新在 AI 侧不产生任何回声.`,
        confidenceLabel: confidence,
        severity: "critical",
        evidence: [{ official_evidence_rate: 0, valid_answers: valid.length }],
      });
    } else {
      findings.push({
        moduleId: this.id,
        title: "官网承接面",
        statement: `${Math.round(officialEvidenceRate * 100)}% 的回答引用了官网, 官网已进入证据链. 承接面越窄, 越依赖第三方转述 — 扩结构化产品角色页可提高被直接引用的概率.`,
        confidenceLabel: confidence,
        severity: officialEvidenceRate < 0.2 ? "warn" : "info",
        evidence: [{ official_evidence_rate: officialEvidenceRate }],
      });
    }

    // ---- Suggestions: top cited surfaces where the brand never appears ----
    const suggestions = domains
      .filter((d) => !d.brandPresent && d.type !== "品牌基建")
      .slice(0, 3)
      .map((d) => ({
        action: `在 ${d.domain} (${d.type}) 建立内容存在 — 该域被 AI 引用 ${d.citations} 次, 主品全程缺席`,
        targetSurface: d.domain,
        sourceModule: this.id,
        priority: d.citations,
        dualEngine: true,
        evidence: `source_type=${d.type}, citations=${d.citations}, brand_present=false`,
      }));

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "DoughnutChart", title: "信源类型占比", dataKey: "typeShare" },
        { component: "DataTable", title: "TOP 引用平台", dataKey: "topPlatforms" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${totalCitations}次引用×${domains.length}域`,
        typeShare: typeShare
          .filter((t) => t.citations > 0)
          .map((t) => ({ label: t.type, value: t.citations, share: t.share })),
        topPlatforms: domains.slice(0, 15).map((d) => ({
          domain: d.domain,
          citations: d.citations,
          type: d.type,
          brandPresent: d.brandPresent,
        })),
        officialEvidenceRate,
      },
    };
  }
}
