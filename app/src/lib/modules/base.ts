import type { VisibilityConfig } from "@/lib/config/schema";
import type { IntegrityValidator, MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { RawRecordRow } from "@/lib/db/schema";
import type { LLMClient } from "@/lib/llm/client";

/**
 * L4 分析层 — ModuleEngine (02_System_Design §5).
 *
 * NFR-3: adding a report dimension = registering a Module.
 * Modules are pure over their RunContext, which makes reruns reproducible.
 */

export interface SuggestionDraft {
  action: string;
  targetSurface?: string;
  sourceModule: string;
  priority: number;
  dualEngine?: boolean;
  evidence?: string;
}

/**
 * Tells L5 which components to render and how to map fields to props.
 * The panel registry is data-driven from this — not a switch per module.
 */
export interface DisplayHint {
  component: string;
  title?: string;
  /** Key into ModuleResult.data */
  dataKey: string;
  props?: Record<string, unknown>;
}

export interface ModuleResult {
  moduleId: string;
  metrics: MetricDraft[];
  findings: FindingDraft[];
  displayHints: DisplayHint[];
  suggestions: SuggestionDraft[];
  /** Payload the display hints reference. */
  data: Record<string, unknown>;
  /** Set when required upstream data was missing — renders EmptyState, not zeros. */
  notCollected?: { reason: string };
}

export interface RunContext {
  runId: string;
  config: VisibilityConfig;
  rawRecords: RawRecordRow[];
  llm: LLMClient;
  integrity: IntegrityValidator;
  /** Results of already-executed modules, for modules that depend on others. */
  upstream: Map<string, ModuleResult>;
}

export interface AnalysisModule {
  readonly id: string;
  readonly name: string;
  /** source_types or module ids this module needs. */
  readonly requires: string[];
  analyze(ctx: RunContext): Promise<ModuleResult> | ModuleResult;
}

/** Emit a uniform "not collected" result so the UI can explain the gap honestly. */
export function notCollected(
  moduleId: string,
  reason: string,
): ModuleResult {
  return {
    moduleId,
    metrics: [],
    findings: [
      {
        moduleId,
        title: "未采集",
        statement: reason,
        confidenceLabel: "estimated",
        severity: "warn",
      },
    ],
    displayHints: [],
    suggestions: [],
    data: {},
    notCollected: { reason },
  };
}

export class ModuleEngine {
  private readonly modules = new Map<string, AnalysisModule>();

  register(m: AnalysisModule): this {
    this.modules.set(m.id, m);
    return this;
  }

  get(id: string): AnalysisModule | undefined {
    return this.modules.get(id);
  }

  list(): AnalysisModule[] {
    return [...this.modules.values()];
  }

  /** Topologically order modules so dependencies run first. */
  private order(): AnalysisModule[] {
    const sorted: AnalysisModule[] = [];
    const seen = new Set<string>();
    const visiting = new Set<string>();

    const visit = (m: AnalysisModule) => {
      if (seen.has(m.id)) return;
      if (visiting.has(m.id)) throw new Error(`Module dependency cycle at ${m.id}`);
      visiting.add(m.id);
      for (const dep of m.requires) {
        const depMod = this.modules.get(dep);
        if (depMod) visit(depMod);
      }
      visiting.delete(m.id);
      seen.add(m.id);
      sorted.push(m);
    };

    for (const m of this.modules.values()) visit(m);
    return sorted;
  }

  /**
   * NFR-5 韧性: a module that throws is isolated — it yields a failure result
   * and the remaining modules still run.
   */
  async runAll(
    ctx: Omit<RunContext, "upstream">,
    onProgress?: (moduleId: string, status: "start" | "done" | "failed") => void,
  ): Promise<Map<string, ModuleResult>> {
    const upstream = new Map<string, ModuleResult>();

    for (const m of this.order()) {
      onProgress?.(m.id, "start");
      try {
        const result = await m.analyze({ ...ctx, upstream });
        upstream.set(m.id, result);
        onProgress?.(m.id, "done");
      } catch (e) {
        upstream.set(
          m.id,
          notCollected(m.id, `分析失败: ${e instanceof Error ? e.message : String(e)}`),
        );
        onProgress?.(m.id, "failed");
      }
    }

    return upstream;
  }
}
