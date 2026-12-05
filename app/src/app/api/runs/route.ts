import { NextResponse } from "next/server";
import { executeRun } from "@/lib/orchestrator/run";
import { validateConfig } from "@/lib/config/schema";
import { DEMO_CONFIG } from "@/lib/config/demo";
import { prescriptionsToCsv } from "@/lib/modules/x2-prescriptions";

/**
 * POST /api/runs — execute a real Run (L2 采集 → L4 分析 → X1/X2).
 *
 * Body: { config?: VisibilityConfig, mode?: "one_shot" | "recurring" }
 * Falls back to DEMO_CONFIG when no config is supplied.
 *
 * Serverless note: a full Run makes one LLM call per question × engine, so on
 * Vercel this must stay within the function timeout. Trim question_set or
 * ai_engines for a quick run; longer sweeps belong in a background worker.
 */
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      {
        error: "ANTHROPIC_API_KEY 未配置",
        hint: "本环境无法发起真实采集. 样例数据见 GET /api/runs/sample",
      },
      { status: 503 },
    );
  }

  let body: { config?: unknown; mode?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // Empty body is allowed — it means "run the demo config".
  }

  const candidate = body.config ?? DEMO_CONFIG;
  const validated = validateConfig(candidate);
  if (!validated.ok || !validated.config) {
    return NextResponse.json({ error: "配置校验失败", issues: validated.issues }, { status: 422 });
  }

  const runId = `run-${Date.now()}`;
  const progress: { stage: string; pct: number; message?: string }[] = [];

  try {
    const out = await executeRun({
      runId,
      config: validated.config,
      onProgress: (e) => progress.push({ stage: e.stage, pct: e.pct, message: e.message }),
    });

    return NextResponse.json({
      runId: out.runId,
      status: out.status,
      warnings: out.warnings,
      durationMs: out.finishedAt.getTime() - out.startedAt.getTime(),
      rawRecordCount: out.rawRecords.length,
      modules: Object.fromEntries(
        [...out.modules.entries()].map(([id, r]) => [
          id,
          {
            notCollected: r.notCollected ?? null,
            metricCount: r.metrics.length,
            metrics: r.metrics.map((m) => ({
              key: m.key,
              dims: m.dims ?? {},
              value: m.value ?? null,
              confidenceLabel: m.confidenceLabel,
              sourceRefCount: (m.sourceRefs ?? []).length,
            })),
            findings: r.findings,
          },
        ]),
      ),
      prescriptions: out.prescriptions,
      prescriptionsCsv: prescriptionsToCsv(out.prescriptions),
      progress,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "Run 执行失败", detail: e instanceof Error ? e.message : String(e), progress },
      { status: 500 },
    );
  }
}
