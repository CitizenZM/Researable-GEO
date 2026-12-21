import { NextResponse } from "next/server";
import { getSampleRun } from "@/lib/orchestrator/demo-run";

/**
 * GET /api/runs/sample — structured run output for the sample run.
 *
 * Serialises the module map so the whole analysis (metrics, findings,
 * prescriptions) is inspectable as JSON — this is the "结构化数据 API"
 * deliverable, and also what the lineage view reads from.
 */
export async function GET() {
  const run = await getSampleRun();

  return NextResponse.json({
    runId: run.runId,
    status: "done",
    isSample: run.isSample,
    config: { name: run.config.brand.name, category: run.config.category.name, market: run.config.category.market },
    modules: Object.fromEntries(
      [...run.modules.entries()].map(([id, r]) => [
        id,
        {
          moduleId: r.moduleId,
          notCollected: r.notCollected ?? null,
          metrics: r.metrics.map((m) => ({
            key: m.key,
            dims: m.dims ?? {},
            value: m.value ?? null,
            valueJson: m.valueJson ?? null,
            confidenceLabel: m.confidenceLabel,
            sourceRefs: m.sourceRefs ?? [],
          })),
          findings: r.findings,
          displayHints: r.displayHints,
        },
      ]),
    ),
    prescriptions: run.prescriptions,
    rawRecordCount: run.rawRecords.length,
  });
}
