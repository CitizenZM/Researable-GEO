import { describe, it, expect } from "vitest";
import { M1GeoModule } from "./m1-geo";
import { M4SourcesModule } from "./m4-sources";
import { M13CommunityModule } from "./m13-community";
import type { ModuleResult, RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const stubLLM = {} as LLMClient;
const BRAND = DEMO_CONFIG.brand.name;
const OFFICIAL = DEMO_CONFIG.brand.official_domains[0];
const Q = DEMO_CONFIG.question_set.map((q) => q.id);

let seq = 0;
function record(o: {
  questionId: string;
  engine: string;
  mentioned: boolean;
  rank?: number | null;
  officialCited?: boolean;
  brandsRanked?: string[];
  citedDomains?: string[];
}): RawRecordRow {
  const q = DEMO_CONFIG.question_set.find((x) => x.id === o.questionId);
  return {
    id: `raw-${++seq}`,
    runId: "run-1",
    collector: `ai_engine.${o.engine}`,
    sourceType: "ai_answer",
    key: o.questionId,
    payload: {
      questionId: o.questionId,
      questionText: q?.text ?? o.questionId,
      funnelLayer: q?.funnel_layer ?? "comparison",
      mindwordClass: q?.mindword_class ?? null,
      engine: o.engine,
      engineType: "web_retrieval",
      answerText: "…",
      annotation: {
        mentioned: o.mentioned,
        rank: o.rank ?? null,
        officialCited: o.officialCited ?? false,
        sentiment: null,
        brandsRanked: o.brandsRanked ?? [],
        citedDomains: o.citedDomains ?? [],
      },
    },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function ctxWith(rows: RawRecordRow[], upstream = new Map<string, ModuleResult>()): RunContext {
  return { runId: "run-1", config: DEMO_CONFIG, rawRecords: rows, llm: stubLLM, integrity, upstream };
}

/** Run M1 first so both modules inherit a real confidence label, as in production. */
function withM1(rows: RawRecordRow[]): RunContext {
  const upstream = new Map<string, ModuleResult>();
  const c = ctxWith(rows, upstream);
  upstream.set("m1", new M1GeoModule().analyze(c));
  return ctxWith(rows, upstream);
}

interface PlatformRow {
  domain: string;
  citations: number;
  type: string;
  brandPresent: boolean;
}
interface CommunityRow {
  platform: string;
  citations: number;
  brandPresent: boolean;
  type: "community" | "video";
}

describe("M4 信源结构分析", () => {
  it("reports 未采集 rather than zeros when no AI answers exist", () => {
    const r = new M4SourcesModule().analyze(ctxWith([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toEqual([]);
  });

  it("reports 未采集 when answers were collected but carry no citations", () => {
    const rows = [record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1 })];
    const r = new M4SourcesModule().analyze(withM1(rows));
    expect(r.notCollected).toBeDefined();
  });

  it("classifies known domains and falls back to 其他 for unknowns", () => {
    const rows = [
      record({
        questionId: Q[0],
        engine: "Perplexity",
        mentioned: false,
        citedDomains: [
          "rtings.com", // 垂直评测
          "www.cnet.com", // 顶级媒体, www stripped
          "reddit.com", // 社交社区
          "amazon.com", // 电商渠道
          OFFICIAL, // 品牌基建 (own domain)
          "news.samsung.com", // 品牌基建 (competitor subdomain)
          "totally-unknown-blog.xyz", // 其他
        ],
      }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));
    const byDomain = new Map(
      (r.data.topPlatforms as PlatformRow[]).map((p) => [p.domain, p.type]),
    );

    expect(byDomain.get("rtings.com")).toBe("垂直评测");
    expect(byDomain.get("cnet.com")).toBe("顶级媒体");
    expect(byDomain.get("reddit.com")).toBe("社交社区");
    expect(byDomain.get("amazon.com")).toBe("电商渠道");
    expect(byDomain.get(OFFICIAL)).toBe("品牌基建");
    expect(byDomain.get("news.samsung.com")).toBe("品牌基建");
    expect(byDomain.get("totally-unknown-blog.xyz")).toBe("其他");
  });

  it("flags critical when the brand's own domain never enters the evidence chain", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["cnet.com"] }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));

    const rate = r.metrics.find((m) => m.key === "official_evidence_rate");
    expect(rate?.value).toBe(0);
    const f = r.findings.find((x) => x.title === "官网未进入证据链");
    expect(f?.severity).toBe("critical");
  });

  it("does not flag critical once the official domain is cited", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: [OFFICIAL] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));
    expect(r.metrics.find((m) => m.key === "official_evidence_rate")?.value).toBe(0.5);
    expect(r.findings.some((f) => f.severity === "critical")).toBe(false);
  });

  it("source_type_share sums to ~1 and every slice carries its own dims", () => {
    const rows = [
      record({
        questionId: Q[0],
        engine: "Perplexity",
        mentioned: false,
        citedDomains: ["rtings.com", "cnet.com", "reddit.com", "amazon.com", "unknown.xyz"],
      }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));
    const shares = r.metrics.filter((m) => m.key === "source_type_share");

    const measured = shares.filter((m) => !m.notCollected);
    const total = measured.reduce((s, m) => s + (m.value ?? 0), 0);
    expect(total).toBeCloseTo(1, 6);

    // A source type absent from this run is declared 未采集, never a fabricated 0.
    for (const m of shares.filter((x) => x.notCollected)) {
      expect(integrity.validateMetric(m).value).toBeNull();
    }

    // P2: distinct source_type dims make the slices non-summable by accident.
    const types = shares.map((m) => m.dims?.source_type);
    expect(new Set(types).size).toBe(types.length);
    expect(types.every(Boolean)).toBe(true);
  });

  it("suggests at most the top 3 cited surfaces where the brand is absent", () => {
    const rows = [
      record({
        questionId: Q[0],
        engine: "Perplexity",
        mentioned: false,
        citedDomains: ["a-big.com", "b-mid.com", "c-small.com", "d-tiny.com"],
      }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["a-big.com", "b-mid.com", "c-small.com"] }),
      record({ questionId: Q[2], engine: "Perplexity", mentioned: false, citedDomains: ["a-big.com", "b-mid.com"] }),
      record({ questionId: Q[3], engine: "Perplexity", mentioned: false, citedDomains: ["a-big.com"] }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));

    expect(r.suggestions).toHaveLength(3);
    expect(r.suggestions[0].targetSurface).toBe("a-big.com");
    // priority = citation count, so the ordering is not a flat constant
    expect(r.suggestions[0].priority).toBeGreaterThan(r.suggestions[2].priority);
    expect(r.suggestions.some((s) => s.targetSurface === "d-tiny.com")).toBe(false);
  });

  it("never suggests a surface where the brand already appears", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: ["cnet.com"], brandsRanked: [BRAND] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["rtings.com"] }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));
    expect(r.suggestions.some((s) => s.targetSurface === "cnet.com")).toBe(false);
    expect(r.suggestions.some((s) => s.targetSurface === "rtings.com")).toBe(true);
  });

  it("passes every metric through the integrity validator", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: [OFFICIAL, "rtings.com"] }),
      record({ questionId: Q[1], engine: "ChatGPT", mentioned: false, citedDomains: ["reddit.com", "unknown.xyz"] }),
    ];
    const r = new M4SourcesModule().analyze(withM1(rows));
    expect(r.metrics.length).toBeGreaterThan(0);
    for (const m of r.metrics) {
      expect(() => integrity.validateMetric(m)).not.toThrow();
      expect(integrity.validateMetric(m).confidenceLabel).toBeTruthy();
    }
  });
});

describe("M13 社区 & 视频 surface", () => {
  it("reports 未采集 rather than zeros when no AI answers exist", () => {
    const r = new M13CommunityModule().analyze(ctxWith([]));
    expect(r.notCollected).toBeDefined();
    expect(r.metrics).toEqual([]);
  });

  it("reports 未采集 when the evidence set contains no community surface at all", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["cnet.com", "rtings.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    expect(r.notCollected).toBeDefined();
    // The absence must not be rendered as community_share = 0.
    expect(r.metrics.find((m) => m.key === "community_share")).toBeUndefined();
  });

  it("counts only community/video platforms and excludes editorial domains", () => {
    const rows = [
      record({
        questionId: Q[0],
        engine: "Perplexity",
        mentioned: false,
        citedDomains: ["reddit.com", "youtube.com", "cnet.com", "rtings.com"],
      }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    const platforms = r.data.platforms as CommunityRow[];

    expect(platforms.map((p) => p.platform).sort()).toEqual(["reddit.com", "youtube.com"]);
    expect(platforms.find((p) => p.platform === "youtube.com")!.type).toBe("video");
    expect(platforms.find((p) => p.platform === "reddit.com")!.type).toBe("community");
    // 2 of 4 citations were community/video.
    expect(r.data.communityShare).toBeCloseTo(0.5, 6);
  });

  it("signals that community consensus dominates above the 25% threshold", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["reddit.com", "cnet.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    const f = r.findings.find((x) => x.title === "AI 依赖社区共识形成推荐");
    expect(f).toBeDefined();
    expect(f!.severity).toBe("warn");
  });

  it("marks brandPresent and emits no suggestion for surfaces the brand is already on", () => {
    const rows = [
      // brand mentioned in the answer citing reddit → already present there
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 1, citedDomains: ["reddit.com"], brandsRanked: [BRAND] }),
      // brand absent from the answer citing youtube → an actionable gap
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["youtube.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    const platforms = r.data.platforms as CommunityRow[];

    expect(platforms.find((p) => p.platform === "reddit.com")!.brandPresent).toBe(true);
    expect(platforms.find((p) => p.platform === "youtube.com")!.brandPresent).toBe(false);

    expect(r.suggestions.map((s) => s.targetSurface)).toEqual(["youtube.com"]);
    expect(r.metrics.find((m) => m.key === "brand_absent_community_count")?.value).toBe(1);
  });

  it("prices the 本周可切入清单 by citation count and keeps it single-engine", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["reddit.com", "quora.com"] }),
      record({ questionId: Q[1], engine: "Perplexity", mentioned: false, citedDomains: ["reddit.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    const byPlatform = new Map(r.suggestions.map((s) => [s.targetSurface, s]));

    expect(byPlatform.get("reddit.com")!.priority).toBe(2);
    expect(byPlatform.get("quora.com")!.priority).toBe(1);
    // Community content does not earn Google rank the same way owned content does.
    expect(r.suggestions.every((s) => s.dualEngine === false)).toBe(true);
    expect((r.data.actionable as { platform: string }[]).length).toBe(2);
  });

  it("keeps each platform on its own dims so counts cannot be cross-summed", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: false, citedDomains: ["reddit.com", "youtube.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    const counts = r.metrics.filter((m) => m.key === "community_citation_count");
    expect(counts).toHaveLength(2);
    expect(new Set(counts.map((m) => m.dims?.platform)).size).toBe(2);
    expect(counts.every((m) => m.dims?.surface_type)).toBe(true);
  });

  it("passes every metric through the integrity validator", () => {
    const rows = [
      record({ questionId: Q[0], engine: "Perplexity", mentioned: true, rank: 2, citedDomains: ["reddit.com", "cnet.com"], brandsRanked: [BRAND] }),
      record({ questionId: Q[1], engine: "ChatGPT", mentioned: false, citedDomains: ["youtube.com", "quora.com"] }),
    ];
    const r = new M13CommunityModule().analyze(withM1(rows));
    expect(r.metrics.length).toBeGreaterThan(0);
    for (const m of r.metrics) {
      expect(() => integrity.validateMetric(m)).not.toThrow();
      expect(integrity.validateMetric(m).confidenceLabel).toBeTruthy();
    }
  });
});
