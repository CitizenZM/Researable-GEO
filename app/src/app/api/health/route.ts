import { NextResponse } from "next/server";
import { dbHealth } from "@/lib/db/client";
import { buildModuleEngine } from "@/lib/orchestrator/run";

/** GET /api/health — what this deployment can actually do right now. */
export async function GET() {
  const db = await dbHealth();
  const modules = buildModuleEngine().list().map((m) => m.id);

  return NextResponse.json({
    ok: true,
    capabilities: {
      // Stated plainly so nobody has to infer it from a failure.
      liveCollection: Boolean(process.env.ANTHROPIC_API_KEY),
      persistence: db.ok,
      persistenceReason: db.ok ? undefined : db.reason,
    },
    modules,
    moduleCount: modules.length,
  });
}
