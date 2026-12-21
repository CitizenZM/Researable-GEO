import {
  type BaseCollector,
  type CollectTask,
  type HealthStatus,
  type RawRecordDraft,
  politeMap,
  withRetry,
} from "./base";
import { getLLMClient } from "@/lib/llm/client";

/**
 * serp.* collector — the search-side counterpart to the AI-engine collector.
 *
 * For each configured keyword it records the top-10 organic domains, whether
 * the brand ranks, SERP features present, and the People-Also-Ask pool.
 *
 * Confidence: an LLM-simulated SERP is `estimated`, never `measured`. A real
 * SERP API (DataForSEO etc.) implementing this same interface would return
 * `measured` — that swap is exactly what NFR-3 is for.
 */
export interface SerpPayload {
  term: string;
  intent: string;
  domains: string[];
  brandRanked: boolean;
  brandPosition: number | null;
  paa: string[];
  features: string[];
  monthlyVolume: number | null;
  volumeConfidence: "real" | "estimated";
}

export class SerpCollector implements BaseCollector {
  readonly name = "serp.llm";
  readonly sourceType = "serp" as const;
  readonly costTier = "free" as const;

  async health(): Promise<HealthStatus> {
    if (!process.env.ANTHROPIC_API_KEY) {
      return {
        ok: false,
        reason: "ANTHROPIC_API_KEY 未配置, SERP 采集不可用",
        requiresCredential: "ANTHROPIC_API_KEY",
      };
    }
    return { ok: true };
  }

  async collect(task: CollectTask): Promise<RawRecordDraft[]> {
    const { config } = task;
    if (config.keyword_set.length === 0) return [];

    const llm = getLLMClient();
    const officialDomains = config.brand.official_domains.map((d) =>
      d.toLowerCase().replace(/^www\./, ""),
    );

    return politeMap(
      config.keyword_set,
      async (kw) => {
        if (task.signal?.aborted) throw new Error("aborted");

        const serp = await withRetry(
          () =>
            llm.simulateSerp({
              term: kw.term,
              market: config.category.market,
              category: config.category.name,
              brandName: config.brand.name,
            }),
          { label: `${this.name}:${kw.term}` },
        );

        const domains = serp.domains.map((d) => d.toLowerCase().replace(/^www\./, ""));
        const brandIdx = domains.findIndex((d) => officialDomains.includes(d));

        const payload: SerpPayload = {
          term: kw.term,
          intent: kw.intent,
          domains,
          brandRanked: brandIdx !== -1,
          brandPosition: brandIdx === -1 ? null : brandIdx + 1,
          paa: serp.paa,
          features: serp.features,
          // Volume comes from config, not the model — an LLM cannot know search
          // volume, and inventing one would be exactly the fabrication we forbid.
          monthlyVolume: kw.monthly_volume,
          volumeConfidence: kw.volume_confidence,
        };

        return {
          collector: this.name,
          sourceType: this.sourceType,
          key: kw.term,
          payload,
          fetchedAt: new Date(),
          confidenceLabel: "estimated" as const,
        };
      },
      { concurrency: 3, minDelayMs: 120, maxDelayMs: 400 },
    );
  }
}
