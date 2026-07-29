import {
  type BaseCollector,
  type CollectTask,
  type HealthStatus,
  type RawRecordDraft,
  politeMap,
  withRetry,
} from "./base";
import { getLLMClient } from "@/lib/llm/client";
import type { AIEngine } from "@/lib/config/schema";

/**
 * ai_engine.* collector — asks each configured AI engine every question in the
 * question set and records the raw answer plus its annotation.
 *
 * Confidence semantics (NFR-2):
 *   web_retrieval engine  → "measured"  (the engine actually searched the web)
 *   training_knowledge     → "estimated" (no live retrieval; an approximation)
 *
 * The Vercel-native build reaches engines through the LLM provider rather than
 * a headless browser, so the label is honest about what was really observed.
 */
export class AIEngineCollector implements BaseCollector {
  readonly sourceType = "ai_answer" as const;
  readonly costTier = "free" as const;

  constructor(private readonly engine: AIEngine) {}

  get name(): string {
    return `ai_engine.${this.engine.name.toLowerCase().replace(/\s+/g, "_")}`;
  }

  async health(): Promise<HealthStatus> {
    if (!process.env.ANTHROPIC_API_KEY) {
      return {
        ok: false,
        reason: "ANTHROPIC_API_KEY 未配置, 无法驱动 AI 引擎采集",
        requiresCredential: "ANTHROPIC_API_KEY",
      };
    }
    return { ok: true };
  }

  async collect(task: CollectTask): Promise<RawRecordDraft[]> {
    const llm = getLLMClient();
    const { config } = task;
    const knownBrands = [config.brand.name, ...config.competitors.map((c) => c.name)];

    const confidenceLabel =
      this.engine.type === "web_retrieval" ? ("measured" as const) : ("estimated" as const);

    const drafts = await politeMap(
      config.question_set,
      async (q) => {
        if (task.signal?.aborted) throw new Error("aborted");

        const answer = await withRetry(
          () =>
            llm.answerAsEngine({
              question: q.text,
              engineName: this.engine.name,
              category: config.category.name,
              market: config.category.market,
            }),
          { label: `${this.name}:${q.id}` },
        );

        const annotation = await withRetry(
          () =>
            llm.annotateAnswer({
              answerText: answer.text,
              brandName: config.brand.name,
              officialDomains: config.brand.official_domains,
              knownBrands,
            }),
          { label: `${this.name}:${q.id}:annotate` },
        );

        // Union the domains the answer declared with those the annotator found.
        const citedDomains = [
          ...new Set([...answer.citedDomains, ...annotation.citedDomains]),
        ];

        const draft: RawRecordDraft = {
          collector: this.name,
          sourceType: this.sourceType,
          key: q.id,
          payload: {
            questionId: q.id,
            questionText: q.text,
            funnelLayer: q.funnel_layer,
            mindwordClass: q.mindword_class ?? null,
            engine: this.engine.name,
            engineType: this.engine.type,
            answerText: answer.text,
            annotation: { ...annotation, citedDomains },
          },
          fetchedAt: new Date(),
          confidenceLabel,
        };
        return draft;
      },
      { concurrency: 3, minDelayMs: 120, maxDelayMs: 400 },
    );

    return drafts;
  }
}

/** Build one collector per configured engine. */
export function aiEngineCollectors(engines: AIEngine[]): AIEngineCollector[] {
  return engines.map((e) => new AIEngineCollector(e));
}
