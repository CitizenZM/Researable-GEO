import { NextResponse } from "next/server";
import { executeRun } from "@/lib/orchestrator/run";
import { validateConfig } from "@/lib/config/schema";
import { DEMO_CONFIG } from "@/lib/config/demo";
import { saveConfig, saveRun } from "@/lib/db/repository";
import { dbHealth } from "@/lib/db/client";

/**
 * POST /api/runs/persist — execute a Run and store it.
 *
 * Separate from POST /api/runs so the non-persisting path keeps working with no
 * database. This endpoint states plainly when persistence is unavailable rather
 * than silently discarding the result.
 */
export const maxDuration = 300;

export async function POST(req: Request) {
  const health = await dbHealth();
  if (!health.ok) {
    return NextResponse.json(
      {
        error: "持久化不可用",
        reason: health.reason,
        hint: "设置 DATABASE_URL 后重试；不落库的运行可用 POST /api/runs",
      },
      { status: 503 },
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json(
      { error: "ANTHROPIC_API_KEY 未配置, 无法发起真实采集" },
      { status: 503 },
    );
  }

  let body: { config?: unknown; name?: string } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // Empty body means "run the demo config".
  }

  const validated = validateConfig(body.config ?? DEMO_CONFIG);
  if (!validated.ok || !validated.config) {
    return NextResponse.json(
      { error: "配置校验失败", issues: validated.issues },
      { status: 422 },
    );
  }

  const configId = await saveConfig(validated.config, body.name);
  if (!configId) {
    return NextResponse.json({ error: "配置写入失败" }, { status: 500 });
  }

  try {
    const out = await executeRun({
      runId: `run-${Date.now()}`,
      config: validated.config,
    });

    const runId = await saveRun(out, configId);

    return NextResponse.json({
      runId,
      configId,
      status: out.status,
      warnings: out.warnings,
      durationMs: out.finishedAt.getTime() - out.startedAt.getTime(),
      rawRecordCount: out.rawRecords.length,
      moduleCount: out.modules.size,
      metricCount: [...out.modules.values()].reduce((n, m) => n + m.metrics.length, 0),
      prescriptionCount: out.prescriptions.length,
      persisted: runId != null,
    });
  } catch (e) {
    return NextResponse.json(
      { error: "Run 执行失败", detail: e instanceof Error ? e.message : String(e), configId },
      { status: 500 },
    );
  }
}
