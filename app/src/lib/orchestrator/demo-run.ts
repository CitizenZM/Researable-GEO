import { DEMO_CONFIG } from "@/lib/config/demo";
import { buildModuleEngine } from "./run";
import { generatePrescriptions } from "@/lib/modules/x2-prescriptions";
import { IntegrityValidator } from "@/lib/integrity/validator";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";
import type { ModuleResult } from "@/lib/modules/base";
import type { Prescription } from "@/lib/modules/x2-prescriptions";
import type { VisibilityConfig } from "@/lib/config/schema";

/**
 * Deterministic sample run.
 *
 * Generates plausible AI-answer records with a seeded PRNG, then puts them
 * through the REAL analysis pipeline. Nothing here fabricates a metric — the
 * numbers on screen are genuinely computed, they are just computed from
 * synthetic answers. Every record is therefore labeled `sample`, and the UI
 * shows the 样例数据 banner.
 *
 * This is what makes the dashboard renderable without an API key while keeping
 * the no-fabrication rule intact.
 */

/** mulberry32 — small, fast, reproducible. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITE_POOL = [
  "rtings.com",
  "cnet.com",
  "wirecutter.com",
  "tomsguide.com",
  "reddit.com",
  "youtube.com",
  "bestbuy.com",
  "avsforum.com",
  "digitaltrends.com",
];

/**
 * Per-engine visibility profile. Engines differ in how often they surface the
 * brand — retrieval engines see fresh web content, training-only engines lag.
 */
const ENGINE_BIAS: Record<string, number> = {
  Perplexity: 0.55,
  ChatGPT: 0.34,
  Gemini: 0.42,
  DeepSeek: 0.18,
};

export function generateSampleRecords(config: VisibilityConfig, seed = 42): RawRecordRow[] {
  const rand = rng(seed);
  const rows: RawRecordRow[] = [];
  const competitors = config.competitors.map((c) => c.name);
  let n = 0;

  for (const engine of config.ai_engines) {
    const bias = ENGINE_BIAS[engine.name] ?? 0.3;

    for (const q of config.question_set) {
      // Brand-direct questions are answered far more reliably than category ones.
      const layerBoost =
        q.funnel_layer === "brand_direct" ? 0.45 : q.funnel_layer === "category_discovery" ? -0.15 : 0;
      const mentioned = rand() < Math.min(0.95, Math.max(0.02, bias + layerBoost));

      // Competitors always populate the ranked list so SoV/M3 have a universe.
      const shuffled = [...competitors].sort(() => rand() - 0.5);
      const rank = mentioned ? 1 + Math.floor(rand() * 6) : null;
      const brandsRanked = mentioned
        ? [...shuffled.slice(0, rank! - 1), config.brand.name, ...shuffled.slice(rank! - 1)].slice(0, 5)
        : shuffled.slice(0, 4);

      const citeCount = 2 + Math.floor(rand() * 3);
      const citedDomains = [...CITE_POOL].sort(() => rand() - 0.5).slice(0, citeCount);
      const officialCited = mentioned && rand() < 0.22;
      if (officialCited) citedDomains.push(config.brand.official_domains[0]);

      rows.push({
        id: `sample-raw-${++n}`,
        runId: "sample-run",
        collector: `ai_engine.${engine.name.toLowerCase()}`,
        sourceType: "ai_answer",
        key: q.id,
        payload: {
          questionId: q.id,
          questionText: q.text,
          funnelLayer: q.funnel_layer,
          mindwordClass: q.mindword_class ?? null,
          engine: engine.name,
          engineType: engine.type,
          answerText: `[样例] ${engine.name} 对「${q.text}」的回答摘要.`,
          annotation: {
            mentioned,
            rank,
            officialCited,
            sentiment: mentioned ? (rand() < 0.7 ? "pos" : rand() < 0.85 ? "neu" : "neg") : null,
            brandsRanked,
            citedDomains,
          },
        },
        objectRef: null,
        fetchedAt: new Date("2026-07-28T00:00:00Z"),
        confidenceLabel: "sample",
      } as RawRecordRow);
    }
  }

  return rows;
}

/** Domains that plausibly rank for TV shopping queries in the demo market. */
const SERP_POOL = [
  "rtings.com",
  "cnet.com",
  "wirecutter.com",
  "tomsguide.com",
  "bestbuy.com",
  "amazon.com",
  "digitaltrends.com",
  "techradar.com",
  "reddit.com",
  "youtube.com",
  "avsforum.com",
  "pcmag.com",
];

const PAA_POOL = [
  "What size TV is best for my room?",
  "Is OLED worth it over Mini-LED?",
  "How many nits do I need for a bright room?",
  "Do I need 120Hz for gaming?",
  "Which TV brand is most reliable?",
  "What is the best TV under $1000?",
];

export function generateSampleSerpRecords(
  config: VisibilityConfig,
  seed = 77,
): RawRecordRow[] {
  const rand = rng(seed);
  const official = config.brand.official_domains[0];
  let n = 0;

  return config.keyword_set.map((kw) => {
    const shuffled = [...SERP_POOL].sort(() => rand() - 0.5).slice(0, 10);

    // Navigational (brand-name) queries are easy to own; category queries are not.
    // This is the "占品牌名, 丢品类需求" shape M12 exists to detect.
    const rankProb = kw.intent === "navigational" ? 0.95 : 0.2;
    const brandRanked = rand() < rankProb;
    const domains = brandRanked
      ? [...shuffled.slice(0, 2), official, ...shuffled.slice(2)].slice(0, 10)
      : shuffled;

    const brandIdx = domains.indexOf(official);
    const paaCount = Math.floor(rand() * 5);

    return {
      id: `sample-serp-${++n}`,
      runId: "sample-run",
      collector: "serp.llm",
      sourceType: "serp",
      key: kw.term,
      payload: {
        term: kw.term,
        intent: kw.intent,
        domains,
        brandRanked,
        brandPosition: brandIdx === -1 ? null : brandIdx + 1,
        paa: [...PAA_POOL].sort(() => rand() - 0.5).slice(0, paaCount),
        features: rand() < 0.4 ? ["featured_snippet", "paa"] : ["paa"],
        monthlyVolume: kw.monthly_volume,
        volumeConfidence: kw.volume_confidence,
      },
      objectRef: null,
      fetchedAt: new Date("2026-07-28T00:00:00Z"),
      confidenceLabel: "sample",
    } as RawRecordRow;
  });
}

/**
 * Sample PR/media corpus, deliberately noisy so the L3 funnel has something to
 * remove: syndicated reprints, deal-aggregator posts, and off-category articles
 * — the three noise classes that inflate raw competitor 声量 in practice.
 */
export function generateSamplePrRecords(
  config: VisibilityConfig,
  seed = 91,
): RawRecordRow[] {
  const rand = rng(seed);
  const rows: RawRecordRow[] = [];
  let n = 0;

  const editorial = ["cnet.com", "tomsguide.com", "digitaltrends.com", "techradar.com", "avsforum.com"];
  const noise = ["slickdeals.net", "dealnews.com", "coupons.example.com"];

  const scopes = [
    { name: config.brand.name, articles: 18, noiseRatio: 0.15, syndicationRatio: 0.15 },
    // Competitors buy far more syndication — this is what M9 exists to expose.
    ...config.competitors.slice(0, 2).map((c, i) => ({
      name: c.name,
      articles: 40 + i * 20,
      noiseRatio: 0.35,
      syndicationRatio: 0.4,
    })),
  ];

  for (const scope of scopes) {
    // A small pool of real headlines; syndication reprints them verbatim.
    const headlines = Array.from(
      { length: Math.ceil(scope.articles * (1 - scope.syndicationRatio)) },
      (_, i) => `${scope.name} announces ${config.category.name} lineup update ${i + 1}`,
    );

    for (let i = 0; i < scope.articles; i++) {
      const isNoise = rand() < scope.noiseRatio;
      const domain = isNoise
        ? noise[Math.floor(rand() * noise.length)]
        : editorial[Math.floor(rand() * editorial.length)];
      const title = headlines[Math.floor(rand() * headlines.length)];

      rows.push({
        id: `sample-pr-${++n}`,
        runId: "sample-run",
        collector: "pr.sample",
        sourceType: "pr",
        key: scope.name,
        payload: {
          brandScope: scope.name,
          url: `https://${domain}/article-${n}`,
          domain,
          title: isNoise ? `${scope.name} discount roundup ${n}` : title,
          text: isNoise
            ? `Save on electronics today. Coupon codes and deals roundup.`
            : `${scope.name} expands its ${config.category.name} range with new models.`,
        },
        objectRef: null,
        fetchedAt: new Date("2026-07-28T00:00:00Z"),
        confidenceLabel: "sample",
      } as RawRecordRow);
    }
  }

  return rows;
}

export interface SampleRun {
  runId: string;
  config: VisibilityConfig;
  rawRecords: RawRecordRow[];
  modules: Map<string, ModuleResult>;
  prescriptions: Prescription[];
  isSample: true;
}

let cached: SampleRun | null = null;

export async function getSampleRun(): Promise<SampleRun> {
  if (cached) return cached;

  const config = DEMO_CONFIG;
  const rawRecords = [
    ...generateSampleRecords(config),
    ...generateSampleSerpRecords(config),
    ...generateSamplePrRecords(config),
  ];
  const integrity = new IntegrityValidator(config);
  const engine = buildModuleEngine();

  const modules = await engine.runAll({
    runId: "sample-run",
    config,
    rawRecords,
    // No module in this build calls the LLM during analysis; collection does.
    llm: {} as LLMClient,
    integrity,
  });

  // Sample provenance overrides whatever the modules inferred — these answers
  // were generated, not observed, and the label must say so.
  for (const result of modules.values()) {
    for (const m of result.metrics) if (!m.notCollected) m.confidenceLabel = "sample";
    for (const f of result.findings) f.confidenceLabel = "sample";
    if (result.data && typeof result.data === "object") {
      (result.data as Record<string, unknown>).confidence = "sample";
    }
  }

  cached = {
    runId: "sample-run",
    config,
    rawRecords,
    modules,
    prescriptions: generatePrescriptions(modules),
    isSample: true,
  };
  return cached;
}
