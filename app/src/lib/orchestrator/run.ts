import type { VisibilityConfig } from "@/lib/config/schema";
import { CollectorRegistry, type RawRecordDraft } from "@/lib/collectors/base";
import { aiEngineCollectors } from "@/lib/collectors/ai-engine";
import { SerpCollector } from "@/lib/collectors/serp";
import { ModuleEngine, type ModuleResult } from "@/lib/modules/base";
import { M1GeoModule } from "@/lib/modules/m1-geo";
import { M2MindwordModule } from "@/lib/modules/m2-mindword";
import { M3CompetitorModule } from "@/lib/modules/m3-competitor";
import { M4SourcesModule } from "@/lib/modules/m4-sources";
import { M5PrModule } from "@/lib/modules/m5-pr";
import { M6AttributionModule } from "@/lib/modules/m6-attribution";
import { M8CampaignModule } from "@/lib/modules/m8-campaign";
import { M12SeoModule } from "@/lib/modules/m12-seo";
import { M9CleaningModule } from "@/lib/modules/m9-cleaning";
import { M10SemanticModule } from "@/lib/modules/m10-semantic";
import { M11EcommerceModule } from "@/lib/modules/m11-ecommerce";
import { M7KolModule } from "@/lib/modules/m7-kol";
import { M13CommunityModule } from "@/lib/modules/m13-community";
import { X1DiagnosisModule } from "@/lib/modules/x1-diagnosis";
import { generatePrescriptions, type Prescription } from "@/lib/modules/x2-prescriptions";
import { IntegrityValidator, IntegrityViolation } from "@/lib/integrity/validator";
import { getLLMClient } from "@/lib/llm/client";
import type { RawRecordRow } from "@/lib/db/schema";

/**
 * JobOrchestrator — the L1→L5 pipeline (03_Data_Workflow §2).
 *
 * run.status: pending → collecting → cleaning → analyzing → synthesizing → rendering → done
 * A failed collector or module degrades the run to `partial` rather than killing it (NFR-5).
 */

export type RunStatus =
  | "pending"
  | "collecting"
  | "cleaning"
  | "analyzing"
  | "synthesizing"
  | "rendering"
  | "done"
  | "failed"
  | "partial";

export interface RunProgressEvent {
  stage: RunStatus;
  moduleId?: string;
  pct: number;
  message?: string;
}

export interface RunOutput {
  runId: string;
  status: RunStatus;
  config: VisibilityConfig;
  rawRecords: RawRecordRow[];
  modules: Map<string, ModuleResult>;
  prescriptions: Prescription[];
  warnings: string[];
  startedAt: Date;
  finishedAt: Date;
}

export function buildModuleEngine(): ModuleEngine {
  return new ModuleEngine()
    .register(new M1GeoModule())
    .register(new M2MindwordModule())
    .register(new M3CompetitorModule())
    .register(new M4SourcesModule())
    .register(new M13CommunityModule())
    .register(new M7KolModule())
    .register(new M9CleaningModule())
    // M10 declares requires=["m9"], so ModuleEngine.order() guarantees M9 runs
    // first regardless of registration order. Registered here anyway so reading
    // the list top-to-bottom matches execution.
    .register(new M10SemanticModule())
    .register(new M11EcommerceModule())
    .register(new M12SeoModule())
    .register(new M5PrModule())
    // M6/M8 must precede X1 — rule ③ reads their lag_corr_peak / bsr_delta.
    // ModuleEngine.order() only sorts by module-id dependencies, and these two
    // declare source_types, so registration order is what guarantees it.
    .register(new M6AttributionModule())
    .register(new M8CampaignModule())
    .register(new X1DiagnosisModule());
}

export function buildCollectorRegistry(config: VisibilityConfig): CollectorRegistry {
  const reg = new CollectorRegistry();
  for (const c of aiEngineCollectors(config.ai_engines)) reg.register(c);
  if (config.keyword_set.length > 0) reg.register(new SerpCollector());
  return reg;
}

/** Turn collector drafts into row-shaped records with stable ids. */
function toRows(runId: string, drafts: RawRecordDraft[], offset: number): RawRecordRow[] {
  return drafts.map(
    (d, i) =>
      ({
        id: `${runId}-raw-${offset + i}`,
        runId,
        collector: d.collector,
        sourceType: d.sourceType,
        key: d.key,
        payload: d.payload,
        objectRef: null,
        fetchedAt: d.fetchedAt,
        confidenceLabel: d.confidenceLabel,
      }) as RawRecordRow,
  );
}

export async function executeRun(opts: {
  runId: string;
  config: VisibilityConfig;
  onProgress?: (e: RunProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<RunOutput> {
  const { runId, config, onProgress } = opts;
  const startedAt = new Date();
  const warnings: string[] = [];
  let degraded = false;

  const integrity = new IntegrityValidator(config);
  const llm = getLLMClient();

  // ---- L2 采集 ----
  onProgress?.({ stage: "collecting", pct: 0, message: "启动采集器" });
  const registry = buildCollectorRegistry(config);
  const collectors = registry.list();
  const rawRecords: RawRecordRow[] = [];

  for (const [i, collector] of collectors.entries()) {
    if (opts.signal?.aborted) break;
    try {
      const health = await collector.health();
      if (!health.ok) {
        warnings.push(`${collector.name} 不可用: ${health.reason}`);
        degraded = true;
        continue;
      }
      const drafts = await collector.collect({ runId, config, signal: opts.signal });
      rawRecords.push(...toRows(runId, drafts, rawRecords.length));
    } catch (e) {
      // NFR-5: an exhausted collector marks the run partial, it does not abort it.
      warnings.push(
        `${collector.name} 采集失败: ${e instanceof Error ? e.message : String(e)}`,
      );
      degraded = true;
    }
    onProgress?.({
      stage: "collecting",
      pct: Math.round(((i + 1) / collectors.length) * 100),
      message: collector.name,
    });
  }

  // ---- L4 分析 ----
  onProgress?.({ stage: "analyzing", pct: 0 });
  const engine = buildModuleEngine();
  const modules = await engine.runAll(
    { runId, config, rawRecords, llm, integrity },
    (moduleId, status) => {
      if (status === "failed") {
        warnings.push(`模块 ${moduleId} 分析失败`);
        degraded = true;
      }
      onProgress?.({ stage: "analyzing", moduleId, pct: 50, message: `${moduleId}:${status}` });
    },
  );

  for (const [id, r] of modules) {
    if (r.notCollected) {
      warnings.push(`模块 ${id} 未采集: ${r.notCollected.reason}`);
      degraded = true;
    }
  }

  // ---- 综合层 X2 ----
  onProgress?.({ stage: "synthesizing", pct: 80 });
  const prescriptions = generatePrescriptions(modules);

  // ---- 诚信闸门: every metric must survive the validator before it can be shown ----
  for (const result of modules.values()) {
    for (const m of result.metrics) {
      try {
        integrity.validateMetric(m);
      } catch (e) {
        if (e instanceof IntegrityViolation) {
          warnings.push(e.message);
          degraded = true;
        } else throw e;
      }
    }
  }

  const status: RunStatus = rawRecords.length === 0 ? "failed" : degraded ? "partial" : "done";
  onProgress?.({ stage: status, pct: 100 });

  return {
    runId,
    status,
    config,
    rawRecords,
    modules,
    prescriptions,
    warnings,
    startedAt,
    finishedAt: new Date(),
  };
}
