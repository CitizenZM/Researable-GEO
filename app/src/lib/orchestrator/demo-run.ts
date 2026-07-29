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
  const rawRecords = generateSampleRecords(config);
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
