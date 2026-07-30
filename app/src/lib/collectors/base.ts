import type { ConfidenceLabel, VisibilityConfig } from "@/lib/config/schema";

/**
 * L2 采集层 — BaseCollector (02_System_Design §6).
 *
 * NFR-3 可插拔: adding a data source = adding a Collector class.
 * Paid and free implementations of the same source_type are interchangeable;
 * `config.ai_engines[].collector` picks which one runs.
 */

export type SourceType =
  | "ai_answer"
  | "serp"
  | "review"
  | "trend"
  | "pr"
  | "ecom"
  | "reddit"
  | "youtube";

export type CostTier = "paid" | "free";

export interface CollectTask {
  runId: string;
  config: VisibilityConfig;
  /** Narrows what this invocation should fetch, e.g. a single engine. */
  scope?: Record<string, string>;
  signal?: AbortSignal;
}

export interface RawRecordDraft {
  collector: string;
  sourceType: SourceType;
  key: string | null;
  payload: unknown;
  fetchedAt: Date;
  confidenceLabel: ConfidenceLabel;
}

export interface HealthStatus {
  ok: boolean;
  /** Why the collector cannot run — surfaced pre-flight so a Run isn't launched blind. */
  reason?: string;
  requiresCredential?: string;
}

export interface BaseCollector {
  /** e.g. "ai_engine.perplexity" */
  readonly name: string;
  readonly sourceType: SourceType;
  readonly costTier: CostTier;
  collect(task: CollectTask): Promise<RawRecordDraft[]>;
  health(): Promise<HealthStatus>;
}

export class CollectorRegistry {
  private readonly collectors = new Map<string, BaseCollector>();

  register(c: BaseCollector): this {
    this.collectors.set(c.name, c);
    return this;
  }

  get(name: string): BaseCollector | undefined {
    return this.collectors.get(name);
  }

  /** Resolve by source type, preferring free implementations unless told otherwise. */
  resolve(sourceType: SourceType, prefer: CostTier = "free"): BaseCollector | undefined {
    const candidates = [...this.collectors.values()].filter((c) => c.sourceType === sourceType);
    return candidates.find((c) => c.costTier === prefer) ?? candidates[0];
  }

  list(): BaseCollector[] {
    return [...this.collectors.values()];
  }

  async healthReport(): Promise<Record<string, HealthStatus>> {
    const out: Record<string, HealthStatus> = {};
    await Promise.all(
      this.list().map(async (c) => {
        try {
          out[c.name] = await c.health();
        } catch (e) {
          out[c.name] = { ok: false, reason: e instanceof Error ? e.message : String(e) };
        }
      }),
    );
    return out;
  }
}

export const registry = new CollectorRegistry();

/**
 * NFR-7 采集礼貌 — bounded concurrency with jittered spacing.
 * Free browser/scrape collectors must not hammer a source.
 */
export async function politeMap<T, R>(
  items: T[],
  fn: (item: T, index: number) => Promise<R>,
  opts: { concurrency?: number; minDelayMs?: number; maxDelayMs?: number } = {},
): Promise<R[]> {
  const { concurrency = 3, minDelayMs = 0, maxDelayMs = 0 } = opts;
  const results = new Array<R>(items.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < items.length) {
      const i = cursor++;
      if (maxDelayMs > 0) {
        const jitter = minDelayMs + Math.random() * (maxDelayMs - minDelayMs);
        await new Promise((r) => setTimeout(r, jitter));
      }
      results[i] = await fn(items[i], i);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

/** NFR-5 韧性: retry with exponential backoff; a exhausted collector marks the run partial. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; baseMs?: number; label?: string } = {},
): Promise<T> {
  const { attempts = 3, baseMs = 500, label = "task" } = opts;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, baseMs * 2 ** i + Math.random() * 200));
      }
    }
  }
  throw new Error(
    `${label} failed after ${attempts} attempts: ${
      lastErr instanceof Error ? lastErr.message : String(lastErr)
    }`,
  );
}
