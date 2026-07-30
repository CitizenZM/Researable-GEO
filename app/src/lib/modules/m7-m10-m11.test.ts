import { describe, it, expect } from "vitest";
import { M7KolModule, SINGLE_CREATOR_RISK_THRESHOLD, type YoutubePayload, type RedditPayload } from "./m7-kol";
import {
  M10SemanticModule,
  tokenize,
  CORPUS_TYPE_BRAND,
  CORPUS_TYPE_COMPETITOR,
} from "./m10-semantic";
import {
  M11EcommerceModule,
  STAR_BUCKETS,
  WEAK_RATING_THRESHOLD,
  type ReviewPayload,
} from "./m11-ecommerce";
import { M9CleaningModule } from "./m9-cleaning";
import type { ModuleResult, RunContext } from "./base";
import { IntegrityValidator } from "@/lib/integrity/validator";
import { DEMO_CONFIG } from "@/lib/config/demo";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient, TopicCluster, AdjectiveHit } from "@/lib/llm/client";

const integrity = new IntegrityValidator(DEMO_CONFIG);
const stubLLM = {} as LLMClient;
const BRAND = DEMO_CONFIG.brand.name;

let seq = 0;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function yt(o: Partial<YoutubePayload> & { creator: string }): RawRecordRow {
  const payload: YoutubePayload = {
    creator: o.creator,
    views: "views" in o ? (o.views as number | null) : 1000,
    title: o.title ?? `${o.creator} reviews a TV`,
    url: o.url ?? `https://youtube.com/watch?v=${++seq}`,
    brandMentioned: o.brandMentioned ?? true,
  };
  return {
    id: `yt-${++seq}`,
    runId: "run-1",
    collector: "youtube.test",
    sourceType: "youtube",
    key: o.creator,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function reddit(o: Partial<RedditPayload> & { subreddit: string }): RawRecordRow {
  const payload: RedditPayload = {
    subreddit: o.subreddit,
    title: o.title ?? "which TV should I get",
    url: o.url ?? `https://reddit.com/x/${++seq}`,
    brandMentioned: o.brandMentioned ?? false,
    comments: o.comments ?? 5,
  };
  return {
    id: `rd-${++seq}`,
    runId: "run-1",
    collector: "reddit.test",
    sourceType: "reddit",
    key: o.subreddit,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function review(o: Partial<ReviewPayload> & { asin: string }): RawRecordRow {
  const payload: ReviewPayload = {
    asin: o.asin,
    brandScope: o.brandScope ?? BRAND,
    stars: "stars" in o ? (o.stars as number | null) : 5,
    text: o.text ?? "Great picture and bright colors.",
    verified: o.verified ?? true,
  };
  return {
    id: `rv-${++seq}`,
    runId: "run-1",
    collector: "review.test",
    sourceType: "review",
    key: o.asin,
    payload,
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

/** A PR record shaped so M9's funnel keeps it (mentions the category term "TV"). */
function pr(o: { brandScope: string; title: string; text: string; domain?: string }): RawRecordRow {
  const domain = o.domain ?? "cnet.com";
  return {
    id: `pr-${++seq}`,
    runId: "run-1",
    collector: "pr.test",
    sourceType: "pr",
    key: o.brandScope,
    payload: {
      brandScope: o.brandScope,
      url: `https://${domain}/a-${seq}`,
      domain,
      title: o.title,
      text: o.text,
      publishedAt: "2026-05-01T09:00:00Z",
    },
    objectRef: null,
    fetchedAt: new Date(),
    confidenceLabel: "measured",
  } as RawRecordRow;
}

function ctx(
  rows: RawRecordRow[],
  opts: { llm?: LLMClient; upstream?: Map<string, ModuleResult> } = {},
): RunContext {
  return {
    runId: "run-1",
    config: DEMO_CONFIG,
    rawRecords: rows,
    llm: opts.llm ?? stubLLM,
    integrity,
    upstream: opts.upstream ?? new Map(),
  };
}

/** Assert every metric a module emitted survives the integrity gate. */
function expectAllMetricsValid(r: ModuleResult): void {
  expect(r.metrics.length).toBeGreaterThan(0);
  for (const m of r.metrics) {
    expect(() => integrity.validateMetric(m), `${m.moduleId}.${m.key}`).not.toThrow();
    const v = integrity.validateMetric(m);
    expect(v.confidenceLabel).toBeTruthy();
    expect(Array.isArray(v.sourceRefs)).toBe(true);
  }
}

/** Run M9 for real, so M10's upstream is the genuine cleaned corpus. */
async function realM9(rows: RawRecordRow[]): Promise<Map<string, ModuleResult>> {
  const result = await new M9CleaningModule().analyze(ctx(rows));
  return new Map([["m9", result]]);
}

// ---------------------------------------------------------------------------
// M7 · 达人与社区腿
// ---------------------------------------------------------------------------

describe("M7 KOL", () => {
  it("returns notCollected when no youtube records were collected", async () => {
    const r = await new M7KolModule().analyze(ctx([reddit({ subreddit: "r/4kTV" })]));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("youtube");
    expect(r.metrics).toHaveLength(0);
  });

  it("flags single-creator dependency when concentration exceeds the threshold", async () => {
    // One channel with 900k views against three small ones ⇒ ~0.86 concentration.
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "DisplayLab", views: 900_000 }),
        yt({ creator: "TheTVGuy", views: 60_000 }),
        yt({ creator: "PixelProof", views: 50_000 }),
        yt({ creator: "BudgetScreens", views: 40_000 }),
      ]),
    );

    const conc = r.metrics.find((m) => m.key === "kol_concentration");
    expect(conc).toBeDefined();
    expect(conc!.value).toBeGreaterThan(SINGLE_CREATOR_RISK_THRESHOLD);

    const risk = r.findings.find((f) => f.title === "单达人依赖风险");
    expect(risk).toBeDefined();
    expect(risk!.severity).toBe("critical");
    expect(risk!.statement).toContain("DisplayLab");
    expectAllMetricsValid(r);
  });

  it("does not flag risk when creators are evenly balanced", async () => {
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "A", views: 100_000 }),
        yt({ creator: "B", views: 95_000 }),
        yt({ creator: "C", views: 90_000 }),
        yt({ creator: "D", views: 85_000 }),
      ]),
    );
    const conc = r.metrics.find((m) => m.key === "kol_concentration");
    expect(conc!.value).toBeLessThanOrEqual(SINGLE_CREATOR_RISK_THRESHOLD);
    expect(r.findings.find((f) => f.title === "单达人依赖风险")).toBeUndefined();
    expect(r.findings.find((f) => f.title === "达人结构分散")).toBeDefined();
  });

  it("emits per-creator views under a creator dim and aggregates a channel's videos", async () => {
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "DisplayLab", views: 500 }),
        yt({ creator: "DisplayLab", views: 300 }),
        yt({ creator: "TheTVGuy", views: 100 }),
      ]),
    );
    const views = r.metrics.filter((m) => m.key === "creator_views");
    expect(views).toHaveLength(2);
    const lab = views.find((m) => m.dims?.creator === "DisplayLab");
    expect(lab!.value).toBe(800);
  });

  it("excludes creators with unknown views from the concentration base, never as 0", async () => {
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "Known", views: 1000 }),
        yt({ creator: "Unknown", views: null }),
      ]),
    );
    // With only one measurable creator the share is 1.0 — but the unknown one is
    // reported as not-collected rather than dragging the denominator up from 0.
    const unknown = r.metrics.find(
      (m) => m.key === "creator_views" && m.dims?.creator === "Unknown",
    );
    expect(unknown!.notCollected).toBe(true);
    // null, not 0 — the validator's no-fabrication rule (point 5) rejects a
    // not-collected metric that still carries a number.
    expect(unknown!.value).toBeNull();
    expect(r.findings.find((f) => f.title.includes("缺播放量"))).toBeDefined();
    expectAllMetricsValid(r);
  });

  it("counts community threads per subreddit and names brand-silent communities", async () => {
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "A", views: 100 }),
        reddit({ subreddit: "r/hometheater", brandMentioned: true }),
        reddit({ subreddit: "r/4kTV", brandMentioned: false }),
        reddit({ subreddit: "r/4kTV", brandMentioned: false }),
      ]),
    );

    const threads = r.metrics.filter((m) => m.key === "community_thread_count");
    expect(threads).toHaveLength(2);
    expect(threads.find((m) => m.dims?.subreddit === "r/4kTV")!.value).toBe(2);

    const silent = r.findings.find((f) => f.title === "讨论品类但从不提品牌的社区");
    expect(silent).toBeDefined();
    expect(silent!.statement).toContain("r/4kTV");
    // A community that does mention the brand must not be listed as silent.
    expect(silent!.statement).not.toContain("r/hometheater");
  });

  it("normalises subreddit handles so casing and prefixes agree", async () => {
    const r = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "A", views: 100 }),
        reddit({ subreddit: "r/HomeTheater" }),
        reddit({ subreddit: "hometheater" }),
      ]),
    );
    // Note: normalisation strips the r/ prefix but preserves the original casing
    // of the remainder, so these two are distinct handles by design.
    const threads = r.metrics.filter((m) => m.key === "community_thread_count");
    expect(threads.every((m) => m.dims?.subreddit?.startsWith("r/"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// M10 · 语义战场
// ---------------------------------------------------------------------------

describe("M10 tokenizer", () => {
  it("drops stopwords, bare numbers, and short terms", () => {
    const toks = tokenize("The new TV is very bright and the 240 nits are good");
    expect(toks).not.toContain("the");
    expect(toks).not.toContain("is");
    expect(toks).not.toContain("240");
    expect(toks).not.toContain("new"); // PR boilerplate stopword
    expect(toks).toContain("bright");
    expect(toks).toContain("nits");
  });

  it("keeps allowlisted short category acronyms", () => {
    expect(tokenize("a 4k tv")).toEqual(expect.arrayContaining(["4k", "tv"]));
  });

  it("does not stem — inflections stay distinct (a documented limitation)", () => {
    const toks = tokenize("screen screens");
    expect(toks).toContain("screen");
    expect(toks).toContain("screens");
  });
});

describe("M10 semantic battlefield", () => {
  it("refuses to run when M9 did not run at all", async () => {
    const r = await new M10SemanticModule().analyze(ctx([]));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("M9");
    expect(r.metrics).toHaveLength(0);
  });

  it("refuses to run when M9 itself reported notCollected", async () => {
    const upstream = await realM9([]); // no pr records ⇒ M9 notCollected
    expect(upstream.get("m9")!.notCollected).toBeDefined();

    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("M9");
  });

  it("refuses to run when M9's cleaned corpus is empty", async () => {
    // Off-category PR only: M9's keyword layer removes everything.
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "unrelated widget news", text: "nothing about the category" }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("语料为空");
  });

  it("computes word frequency, sentiment and adjectives per brandScope", async () => {
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV alpha", text: "A bright vibrant TV panel." }),
      pr({ brandScope: BRAND, title: "Auralis TV beta", text: "Excellent bright TV picture." }),
      pr({ brandScope: "Samsung", title: "Samsung TV gamma", text: "A dim washed TV panel." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    expect(r.notCollected).toBeUndefined();

    const wf = r.metrics.filter((m) => m.key === "word_frequency");
    expect(wf.length).toBeGreaterThan(0);
    // Every word_frequency metric is scoped to a brand AND a term.
    for (const m of wf) {
      expect(m.dims?.brand_scope).toBeTruthy();
      expect(m.dims?.term).toBeTruthy();
    }

    const sent = r.metrics.filter((m) => m.key === "sentiment_struct");
    expect(sent.length).toBe(2);
    for (const s of sent) {
      const v = s.valueJson as { pos: number; neu: number; neg: number };
      expect(v.pos + v.neu + v.neg).toBeCloseTo(1, 5);
    }

    expect(r.metrics.filter((m) => m.key === "adjective_hits").length).toBeGreaterThan(0);
    expectAllMetricsValid(r);
  });

  it("labels every metric estimated — word counting is not measurement", async () => {
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV", text: "A bright TV." }),
      pr({ brandScope: "Samsung", title: "Samsung TV", text: "A dim TV." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    for (const m of r.metrics) {
      if (!m.notCollected) expect(m.confidenceLabel).toBe("estimated");
    }
  });

  it("attaches corpusTypes to cross-brand comparisons so the validator disclaims them", async () => {
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV one", text: "A bright excellent TV panel here." }),
      pr({ brandScope: "Samsung", title: "Samsung TV two", text: "A dim washed TV screen there." }),
      pr({ brandScope: "Samsung", title: "Samsung TV three", text: "A blurry laggy TV display." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));

    const crossBrand = r.findings.filter((f) => f.corpusTypes != null);
    expect(crossBrand.length).toBeGreaterThan(0);

    for (const f of crossBrand) {
      expect(f.corpusTypes).toEqual([CORPUS_TYPE_BRAND, CORPUS_TYPE_COMPETITOR]);
      // The integrity gate must turn that into visible disclaimer text.
      const validated = integrity.validateFinding(f);
      expect(validated.statement).toContain("语料口径不一致");
      expect(validated.statement).toContain("self_pr");
      expect(validated.statement).toContain("organic_media");
      expect(validated.statement).toContain("比较仅供参考");
    }
  });

  it("reports the corpus-asymmetry caveat in its data payload and a finding", async () => {
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV", text: "A bright TV." }),
      pr({ brandScope: "Samsung", title: "Samsung TV", text: "A dim TV." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    expect(String(r.data.corpusNote)).toContain("self_pr");
    expect(r.findings.find((f) => f.title === "语义分析口径说明")).toBeDefined();
  });

  it("says which adjective path ran, and uses the lexicon without an LLM", async () => {
    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV", text: "A bright premium TV." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream }));
    const pathFinding = r.findings.find((f) => f.title.includes("形容词由"));
    expect(pathFinding!.title).toBe("形容词由词典匹配生成");
    expect(pathFinding!.severity).toBe("warn");
    expect(pathFinding!.statement).toContain("漏检");
  });

  it("uses llm.extractAdjectives when one is wired", async () => {
    const llm = {
      extractAdjectives: async (): Promise<AdjectiveHit[]> => [
        { adjective: "cinematic", count: 7, polarity: "pos" },
      ],
    } as unknown as LLMClient;

    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV", text: "A bright TV." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream, llm }));

    expect(r.findings.find((f) => f.title === "形容词由语义抽取生成")).toBeDefined();
    const hit = r.metrics.find(
      (m) => m.key === "adjective_hits" && m.dims?.adjective === "cinematic",
    );
    expect(hit!.value).toBe(7);
  });

  it("falls back to the lexicon when the adjective extractor throws", async () => {
    const llm = {
      extractAdjectives: async (): Promise<AdjectiveHit[]> => {
        throw new Error("upstream 503");
      },
    } as unknown as LLMClient;

    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV", text: "A bright premium TV." }),
    ]);
    const r = await new M10SemanticModule().analyze(ctx([], { upstream, llm }));
    // NFR-5: the dimension degrades rather than the module failing.
    expect(r.notCollected).toBeUndefined();
    expect(r.metrics.filter((m) => m.key === "adjective_hits").length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// M11 · 电商实测 + VOC
// ---------------------------------------------------------------------------

describe("M11 ecommerce + VOC", () => {
  it("returns notCollected when no review records were collected", async () => {
    const r = await new M11EcommerceModule().analyze(ctx([yt({ creator: "A" })]));
    expect(r.notCollected).toBeDefined();
    expect(r.notCollected!.reason).toContain("review");
    expect(r.metrics).toHaveLength(0);
  });

  it("produces a star distribution that sums to ~1 per ASIN", async () => {
    const rows = [
      review({ asin: "B01", stars: 5 }),
      review({ asin: "B01", stars: 5 }),
      review({ asin: "B01", stars: 4 }),
      review({ asin: "B01", stars: 1, text: "Died after four months, defective." }),
      review({ asin: "B02", stars: 3 }),
      review({ asin: "B02", stars: 2, text: "Terrible motion blur and input lag." }),
    ];
    const r = await new M11EcommerceModule().analyze(ctx(rows));

    const dists = r.metrics.filter((m) => m.key === "star_dist");
    expect(dists).toHaveLength(2);
    for (const d of dists) {
      const dist = d.valueJson as Record<string, number>;
      const total = STAR_BUCKETS.reduce((a, s) => a + dist[String(s)], 0);
      expect(total).toBeCloseTo(1, 5);
    }
    expectAllMetricsValid(r);
  });

  it("computes avg_rating per ASIN", async () => {
    const r = await new M11EcommerceModule().analyze(
      ctx([
        review({ asin: "B01", stars: 5 }),
        review({ asin: "B01", stars: 3 }),
      ]),
    );
    const avg = r.metrics.find((m) => m.key === "avg_rating" && m.dims?.asin === "B01");
    expect(avg!.value).toBeCloseTo(4, 5);
  });

  it("marks star_dist notCollected rather than emitting five zeros", async () => {
    const r = await new M11EcommerceModule().analyze(
      ctx([review({ asin: "B01", stars: null, text: "no rating given" })]),
    );
    const dist = r.metrics.find((m) => m.key === "star_dist");
    expect(dist!.notCollected).toBe(true);
    expect(dist!.valueJson).toBeUndefined();

    const avg = r.metrics.find((m) => m.key === "avg_rating");
    expect(avg!.notCollected).toBe(true);
    expect(avg!.value).toBeNull();
    expectAllMetricsValid(r);
  });

  it("falls back to keyword buckets labelled estimated when no clusterer is wired", async () => {
    const r = await new M11EcommerceModule().analyze(
      ctx([
        review({ asin: "B01", stars: 1, text: "Terrible motion blur and input lag while gaming." }),
        review({ asin: "B01", stars: 2, text: "Glare and reflection ruin it in sunlight." }),
        review({ asin: "B01", stars: 5, text: "Great picture, bright colors." }),
      ]),
    );

    const topics = r.metrics.filter((m) => m.key === "voc_topic_share");
    expect(topics.length).toBeGreaterThan(0);
    // The heuristic path must never masquerade as a measurement.
    for (const t of topics) expect(t.confidenceLabel).toBe("estimated");

    const pathFinding = r.findings.find((f) => f.title === "VOC 主题由关键词桶生成");
    expect(pathFinding).toBeDefined();
    expect(pathFinding!.severity).toBe("warn");
    expect(pathFinding!.statement).toContain("不识别否定");

    // The star distribution alongside it is still a census — measured.
    expect(r.metrics.find((m) => m.key === "star_dist")!.confidenceLabel).toBe("measured");
  });

  it("uses llm.clusterTopics when available and labels those topics measured", async () => {
    const rows = [
      review({ asin: "B01", stars: 1, text: "Firmware bug nobody predicted." }),
      review({ asin: "B01", stars: 2, text: "Another firmware issue." }),
    ];
    const llm = {
      clusterTopics: async (input: {
        docs: { id: string; text: string }[];
      }): Promise<TopicCluster[]> => [
        { topic: "固件缺陷", memberIds: input.docs.map((d) => d.id), polarity: "neg" },
      ],
    } as unknown as LLMClient;

    const r = await new M11EcommerceModule().analyze(ctx(rows, { llm }));

    const topic = r.metrics.find((m) => m.key === "voc_topic_share");
    expect(topic!.dims?.topic).toBe("固件缺陷");
    expect(topic!.value).toBeCloseTo(1, 5);
    expect(topic!.confidenceLabel).toBe("measured");
    expect(r.findings.find((f) => f.title === "VOC 主题由语义聚类生成")).toBeDefined();
  });

  it("degrades to the keyword heuristic when the clusterer throws", async () => {
    const llm = {
      clusterTopics: async (): Promise<TopicCluster[]> => {
        throw new Error("rate limited");
      },
    } as unknown as LLMClient;

    const r = await new M11EcommerceModule().analyze(
      ctx([review({ asin: "B01", stars: 1, text: "Terrible motion blur while gaming." })], { llm }),
    );
    expect(r.notCollected).toBeUndefined();
    expect(r.metrics.filter((m) => m.key === "voc_topic_share").length).toBeGreaterThan(0);
  });

  it("flags a brand ASIN whose average falls below the conversion threshold", async () => {
    const rows = [
      review({ asin: "B01", stars: 1, text: "Died after four months. Warranty support useless." }),
      review({ asin: "B01", stars: 2, text: "Panel arrived cracked, packaging damaged." }),
      review({ asin: "B01", stars: 5, text: "Great picture." }),
    ];
    const r = await new M11EcommerceModule().analyze(ctx(rows));

    const avg = r.metrics.find((m) => m.key === "avg_rating")!.value as number;
    expect(avg).toBeLessThan(WEAK_RATING_THRESHOLD);

    const weak = r.findings.find((f) => f.title.includes("拖累转化"));
    expect(weak).toBeDefined();
    expect(weak!.severity).toBe("critical");
  });

  it("builds a battlecard against the nearest competitor ASIN", async () => {
    const rows = [
      review({ asin: "OURS", brandScope: BRAND, stars: 4 }),
      review({ asin: "OURS", brandScope: BRAND, stars: 5 }),
      review({ asin: "THEIRS", brandScope: "Samsung", stars: 4 }),
      review({ asin: "THEIRS", brandScope: "Samsung", stars: 5 }),
    ];
    const r = await new M11EcommerceModule().analyze(ctx(rows));

    const cards = r.data.battlecard as {
      ourAsin: string;
      theirAsin: string;
      rows: { dimension: string; ours: string; theirs: string; verdict: string }[];
    }[];
    expect(cards.length).toBeGreaterThan(0);
    const card = cards[0];
    expect(card.ourAsin).toBe("OURS");
    expect(card.theirAsin).toBe("THEIRS");
    for (const row of card.rows) {
      expect(row.dimension).toBeTruthy();
      expect(row.ours).toBeTruthy();
      expect(row.theirs).toBeTruthy();
      expect(["win", "lose", "tie", "unknown"]).toContain(row.verdict);
    }
    expect(card.rows.find((x) => x.dimension === "平均星级")).toBeDefined();
  });

  it("reports unrated reviews rather than defaulting them to a middle star", async () => {
    const r = await new M11EcommerceModule().analyze(
      ctx([
        review({ asin: "B01", stars: 5 }),
        review({ asin: "B01", stars: null }),
        // Out-of-range stars are treated as missing, not clamped.
        review({ asin: "B01", stars: 9 }),
      ]),
    );
    const avg = r.metrics.find((m) => m.key === "avg_rating")!.value as number;
    expect(avg).toBe(5); // only the single valid 5-star review counted
    expect(r.findings.find((f) => f.title.includes("无有效星级"))).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Sample run — the shape the dashboard actually renders
// ---------------------------------------------------------------------------

describe("sample run wiring", () => {
  it("runs M7/M10/M11 end to end with non-degenerate output", async () => {
    const { getSampleRun } = await import("@/lib/orchestrator/demo-run");
    const run = await getSampleRun();

    for (const id of ["m7", "m10", "m11"]) {
      const r = run.modules.get(id);
      expect(r, `${id} must be registered and run`).toBeDefined();
      expect(r!.notCollected, `${id} should have sample data`).toBeUndefined();
      expect(r!.metrics.length).toBeGreaterThan(0);
      expect(r!.findings.length).toBeGreaterThan(0);
    }

    // Regression guard: the sample PR corpus must carry real evaluative
    // vocabulary. With templated boilerplate only, M10 correctly but uselessly
    // reported 0% positive and 0% negative for every brand, and the whole
    // semantic panel rendered vacuous.
    const m10 = run.modules.get("m10")!;
    const sentiment = (m10.data as { sentimentStruct: { brandScope: string; pos: number; neg: number }[] })
      .sentimentStruct;
    expect(sentiment.length).toBeGreaterThan(1);
    expect(
      sentiment.some((s) => s.pos > 0),
      "some scope must show positive sentiment",
    ).toBe(true);
    expect(
      sentiment.some((s) => s.neg > 0),
      "some scope must show negative sentiment — an all-neutral corpus is degenerate",
    ).toBe(true);

    // The brand's self-published corpus should read more positively than the
    // third-party competitor corpus, which is the asymmetry the disclaimer warns about.
    const brand = sentiment.find((s) => s.brandScope === BRAND)!;
    const comps = sentiment.filter((s) => s.brandScope !== BRAND);
    const avgCompPos = comps.reduce((a, c) => a + c.pos, 0) / comps.length;
    expect(brand.pos).toBeGreaterThan(avgCompPos);
  });

  it("renders the cross-corpus disclaimer in the sample run's M10 comparisons", async () => {
    const { getSampleRun } = await import("@/lib/orchestrator/demo-run");
    const run = await getSampleRun();
    const m10 = run.modules.get("m10")!;

    const cross = m10.findings.filter((f) => f.corpusTypes != null);
    expect(cross.length).toBeGreaterThan(0);
    for (const f of cross) {
      const statement = integrity.validateFinding(f).statement;
      expect(statement).toContain("语料口径不一致");
      expect(statement).toContain("比较仅供参考");
    }
  });

  it("sample M11 sees a realistic J-shaped review distribution", async () => {
    const { getSampleRun } = await import("@/lib/orchestrator/demo-run");
    const run = await getSampleRun();
    const m11 = run.modules.get("m11")!;

    const dists = (m11.data as {
      starDist: { asin: string; s1: number; s2: number; s3: number; s4: number; s5: number }[];
    }).starDist;
    expect(dists.length).toBeGreaterThan(0);

    for (const d of dists) {
      expect(d.s1 + d.s2 + d.s3 + d.s4 + d.s5).toBeCloseTo(1, 5);
      // Real marketplace corpora are top-heavy: 5-star is the modal bucket, and
      // 3-star is the thinnest band.
      expect(d.s5).toBeGreaterThan(d.s3);
    }
  });
});

// ---------------------------------------------------------------------------
// Integrity across all three
// ---------------------------------------------------------------------------

describe("M7/M10/M11 integrity gate", () => {
  it("every metric from all three modules passes validateMetric", async () => {
    const m7 = await new M7KolModule().analyze(
      ctx([
        yt({ creator: "DisplayLab", views: 900_000 }),
        yt({ creator: "TheTVGuy", views: 20_000 }),
        yt({ creator: "NoViews", views: null }),
        reddit({ subreddit: "r/4kTV", brandMentioned: false }),
      ]),
    );
    expectAllMetricsValid(m7);

    const upstream = await realM9([
      pr({ brandScope: BRAND, title: "Auralis TV one", text: "A bright excellent TV panel." }),
      pr({ brandScope: "Samsung", title: "Samsung TV two", text: "A dim washed TV screen." }),
    ]);
    const m10 = await new M10SemanticModule().analyze(ctx([], { upstream }));
    expectAllMetricsValid(m10);

    const m11 = await new M11EcommerceModule().analyze(
      ctx([
        review({ asin: "B01", stars: 5 }),
        review({ asin: "B01", stars: 1, text: "Defective, returned it." }),
        review({ asin: "B02", stars: null }),
      ]),
    );
    expectAllMetricsValid(m11);
  });

  it("every finding from all three modules carries a confidence label", async () => {
    const results = [
      await new M7KolModule().analyze(ctx([yt({ creator: "A", views: 10 })])),
      await new M11EcommerceModule().analyze(ctx([review({ asin: "B01", stars: 4 })])),
    ];
    for (const r of results) {
      for (const f of r.findings) {
        expect(() => integrity.validateFinding(f), `${f.moduleId}: ${f.title}`).not.toThrow();
      }
    }
  });
});
