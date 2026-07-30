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
 * Sample-run time axis. Every generated series is anchored here so PR, trend and
 * BSR records are all on the same calendar and can actually be aligned.
 *
 * The trend/BSR window is 70 days and the PR window 60, so publishing starts
 * only 5 days into the series. A much longer pre-campaign runway would dilute
 * M8's half-vs-half search lift toward 1.0 and mask a real campaign effect.
 */
export const SAMPLE_WINDOW_DAYS = 70;
export const SAMPLE_WINDOW_END = "2026-07-28";
const SAMPLE_WINDOW_END_MS = Date.parse(`${SAMPLE_WINDOW_END}T00:00:00Z`);

/** Day offset (0 = window end) → ISO date. */
function dayOffsetToIso(offsetFromEnd: number): string {
  return new Date(SAMPLE_WINDOW_END_MS - offsetFromEnd * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/**
 * PR bursts, as day-index from the start of the 60-day publishing window.
 * Three campaign pulses — this is the shape M5's cadence-concentration finding
 * is meant to catch, and the driver M6 scans for a lag against.
 *
 * Weighted toward the back half (one early pulse, two late) so the campaign
 * *escalates*. An evenly-spaced schedule puts equal PR volume in both halves of
 * the window, which leaves M8's half-vs-half search lift at ~1.0 and gives the
 * closed-loop check nothing to detect.
 */
const PR_BURST_CENTERS = [10, 38, 50];
/** Later pulses are bigger, the way a ramping campaign actually spends. */
const PR_BURST_WEIGHTS = [0.2, 0.4, 0.4];
const PR_WINDOW_DAYS = 60;

/**
 * Assign a publish day inside the 60-day window: ~80% of articles land within
 * ±1 day of a (weighted) burst centre, the rest drip across the window.
 */
function samplePublishDay(rand: () => number): number {
  if (rand() < 0.8) {
    // Weighted pick over the burst centres.
    const roll = rand();
    let acc = 0;
    let pick = PR_BURST_CENTERS.length - 1;
    for (let i = 0; i < PR_BURST_WEIGHTS.length; i++) {
      acc += PR_BURST_WEIGHTS[i];
      if (roll < acc) { pick = i; break; }
    }
    const center = PR_BURST_CENTERS[pick];
    // ±1 day: a campaign pulse is a two-to-three-day event, not a week. Wider
    // jitter flattens the driver enough that the 7-day rolling mean erases the
    // burst entirely and no lag is recoverable.
    const jitter = Math.floor(rand() * 3) - 1;
    return Math.max(0, Math.min(PR_WINDOW_DAYS - 1, center + jitter));
  }
  return Math.floor(rand() * PR_WINDOW_DAYS);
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

  // Dates are drawn from a SEPARATE stream. Interleaving them into `rand` would
  // shift every subsequent noise/syndication draw and silently change the corpus
  // M9's tests are pinned to.
  const dateRand = rng(seed + 1000);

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

      // Publishing window ends 5 days before the window end, so the trend lift
      // that follows the last burst still falls inside the trend series.
      const publishDay = samplePublishDay(dateRand);
      const publishedAt = `${dayOffsetToIso(PR_WINDOW_DAYS + 5 - publishDay)}T09:00:00Z`;

      // Roughly 40% of editorial headlines name a specific SKU, so M5's per-SKU
      // split has signal. M5 only attributes on an explicit SKU token — generic
      // category headlines stay unattributed, which is the honest default.
      const skuPool = scope.name === config.brand.name
        ? config.brand.product_skus.map((s) => s.sku)
        : [];
      const namedSku =
        !isNoise && skuPool.length > 0 && dateRand() < 0.4
          ? skuPool[Math.floor(dateRand() * skuPool.length)]
          : null;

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
          publishedAt,
          title: isNoise
            ? `${scope.name} discount roundup ${n}`
            : namedSku
              ? `${namedSku} review: ${scope.name} raises the bar`
              : title,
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

/**
 * Search-interest series, one per tracked term, over SAMPLE_WINDOW_DAYS.
 *
 * Shape = base level + weekly seasonality + a lift that trails each PR burst by
 * PR_TO_SEARCH_LAG days + noise. The lag is planted deliberately: M6 exists to
 * recover a transmission window, and a sample run where no lag exists would let
 * M6 "pass" while proving nothing. The recovered peak is still computed by the
 * real `laggedPearson` — nothing here writes a correlation coefficient.
 */
export const PR_TO_SEARCH_LAG = 5;

export function generateSampleTrendRecords(
  config: VisibilityConfig,
  seed = 131,
  /**
   * The brand's PR records. The lift is derived from the dates these actually
   * carry rather than from a replay of the PR generator's PRNG — replaying is
   * fragile (any extra draw in the PR generator desynchronises the histogram and
   * silently destroys the planted lag), and reading the records is exact.
   */
  prRecords: RawRecordRow[] = generateSamplePrRecords(config),
): RawRecordRow[] {
  const rand = rng(seed);

  const dayIndexOf = (iso: string): number =>
    Math.round((Date.parse(iso) - (SAMPLE_WINDOW_END_MS - (SAMPLE_WINDOW_DAYS - 1) * 86_400_000)) / 86_400_000);

  const prPerDay = new Array<number>(SAMPLE_WINDOW_DAYS).fill(0);
  for (const r of prRecords) {
    const p = r.payload as { brandScope?: string; publishedAt?: string };
    if (p.brandScope !== config.brand.name || !p.publishedAt) continue;
    const idx = dayIndexOf(p.publishedAt);
    if (idx >= 0 && idx < SAMPLE_WINDOW_DAYS) prPerDay[idx] += 1;
  }

  // Terms worth tracking: the non-navigational keyword set is the shared
  // battlefield; brand-name demand would move for unrelated reasons.
  const terms = config.keyword_set
    .filter((k) => k.intent !== "navigational")
    .slice(0, 4)
    .map((k) => k.term);

  let n = 0;
  return terms.map((term, termIdx) => {
    const base = 40 + termIdx * 8;

    const series = Array.from({ length: SAMPLE_WINDOW_DAYS }, (_, i) => {
      // Lift from any burst that fired PR_TO_SEARCH_LAG days earlier, decaying
      // over the following few days the way real interest does.
      let lift = 0;
      for (let back = 0; back <= 6; back++) {
        const src = i - PR_TO_SEARCH_LAG - back;
        if (src >= 0) lift += prPerDay[src] * 9 * Math.exp(-back / 2.5);
      }
      const weekly = 6 * Math.sin((i / 7) * Math.PI * 2);
      const noise = (rand() - 0.5) * 8;
      return {
        date: dayOffsetToIso(SAMPLE_WINDOW_DAYS - 1 - i),
        value: Math.max(0, Math.round(base + weekly + lift + noise)),
      };
    });

    return {
      id: `sample-trend-${++n}`,
      runId: "sample-run",
      collector: "trend.sample",
      sourceType: "trend",
      key: term,
      payload: { term, series },
      objectRef: null,
      fetchedAt: new Date(`${SAMPLE_WINDOW_END}T00:00:00Z`),
      confidenceLabel: "sample",
    } as RawRecordRow;
  });
}

/**
 * BSR series per SKU, for the brand and the two competitors M8 puts on the chart.
 *
 * The brand's rank improves gently (BSR number falls) over the window while one
 * competitor's deteriorates — that gives M8's closed-loop and 竞品下行窗 findings
 * something real to detect. BSR is a rank, so a *falling* number is a *better*
 * position; the generator moves the number, the module applies the sign
 * convention via `bsrDelta`.
 */
export function generateSampleEcomRecords(
  config: VisibilityConfig,
  seed = 173,
): RawRecordRow[] {
  const rand = rng(seed);
  let n = 0;
  const rows: RawRecordRow[] = [];

  const scopes: { name: string; asins: string[]; startBsr: number; drift: number }[] = [
    {
      name: config.brand.name,
      // Only SKUs that actually carry an ASIN in config can have a BSR at all.
      asins: config.brand.product_skus
        .filter((s) => s.asin)
        .slice(0, 3)
        .map((s) => s.asin as string),
      startBsr: 640,
      // Negative drift = BSR number falling = rank improving.
      drift: -3.1,
    },
    ...config.competitors.slice(0, 2).map((c, i) => ({
      name: c.name,
      asins: c.skus.slice(0, 2).map((sku) => `SAMPLE-${c.name.toUpperCase()}-${sku.replace(/\s+/g, "")}`),
      // First competitor slides (an opening); the second holds steady.
      startBsr: 210 + i * 130,
      drift: i === 0 ? 2.6 : 0.2,
    })),
  ];

  for (const scope of scopes) {
    for (const asin of scope.asins) {
      const jitterScale = scope.startBsr * 0.06;
      const series = Array.from({ length: SAMPLE_WINDOW_DAYS }, (_, i) => ({
        date: dayOffsetToIso(SAMPLE_WINDOW_DAYS - 1 - i),
        // Floor at 1: rank 0 does not exist, and bsrDelta divides by the old value.
        bsr: Math.max(1, Math.round(scope.startBsr + scope.drift * i + (rand() - 0.5) * jitterScale)),
      }));

      rows.push({
        id: `sample-ecom-${++n}`,
        runId: "sample-run",
        collector: "ecom.sample",
        sourceType: "ecom",
        key: asin,
        payload: { asin, brandScope: scope.name, bsrSeries: series },
        objectRef: null,
        fetchedAt: new Date(`${SAMPLE_WINDOW_END}T00:00:00Z`),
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
  // The trend series is derived from these exact PR records, so generate once
  // and share — regenerating would risk the two drifting apart.
  const prRecords = generateSamplePrRecords(config);
  const rawRecords = [
    ...generateSampleRecords(config),
    ...generateSampleSerpRecords(config),
    ...prRecords,
    ...generateSampleTrendRecords(config, 131, prRecords),
    ...generateSampleEcomRecords(config),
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
