import { NextResponse } from "next/server";
import { listConfigs, saveRun } from "@/lib/db/repository";
import { executeRun } from "@/lib/orchestrator/run";
import { configSchema } from "@/lib/config/schema";
import { dbHealth } from "@/lib/db/client";

/**
 * GET /api/cron/recurring — Vercel Cron entry point (US5.1).
 *
 * Runs every configured recurring config once. Guarded by CRON_SECRET so it is
 * not publicly triggerable: each invocation costs LLM calls.
 */
export const maxDuration = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  // Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const health = await dbHealth();
  if (!health.ok) {
    return NextResponse.json({ error: "持久化不可用", reason: health.reason }, { status: 503 });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY 未配置" }, { status: 503 });
  }

  const configs = await listConfigs(20);
  const results: { configId: string; runId: string | null; status: string; error?: string }[] = [];

  for (const row of configs) {
    const parsed = configSchema.safeParse(row.payload);
    if (!parsed.success) {
      results.push({ configId: row.id, runId: null, status: "invalid_config" });
      continue;
    }
    // Only configs explicitly marked recurring are auto-run.
    if (parsed.data.meta.run_mode !== "recurring") continue;

    try {
      const out = await executeRun({ runId: `cron-${Date.now()}`, config: parsed.data });
      const runId = await saveRun(out, row.id);
      results.push({ configId: row.id, runId, status: out.status });
    } catch (e) {
      results.push({
        configId: row.id,
        runId: null,
        status: "failed",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return NextResponse.json({ ran: results.length, results });
}
