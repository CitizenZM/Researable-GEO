import { NextResponse } from "next/server";
import { getSampleRun } from "@/lib/orchestrator/demo-run";

/**
 * GET /api/lineage?module=m1&key=ai_mention_rate&domain=…
 *
 * US3.2 — every number must be traceable to its raw source. Resolves a metric's
 * source_refs back to the raw records that produced it, so the UI can show the
 * original question, engine, answer text and cited links behind any figure.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const moduleId = url.searchParams.get("module");
  const key = url.searchParams.get("key");

  if (!moduleId || !key) {
    return NextResponse.json({ error: "module 与 key 为必填参数" }, { status: 400 });
  }

  const run = await getSampleRun();
  const mod = run.modules.get(moduleId);
  if (!mod) return NextResponse.json({ error: `未知模块 ${moduleId}` }, { status: 404 });

  // Optional dim filters let the caller pin down one cell of a multi-dim metric.
  const dimFilters = Object.fromEntries(
    [...url.searchParams.entries()].filter(([k]) => !["module", "key"].includes(k)),
  );

  const metric = mod.metrics.find(
    (m) =>
      m.key === key &&
      Object.entries(dimFilters).every(([k, v]) => (m.dims ?? {})[k] === v),
  );

  if (!metric) {
    return NextResponse.json({ error: "未找到匹配的指标" }, { status: 404 });
  }

  const byId = new Map(run.rawRecords.map((r) => [r.id, r]));
  const sources = (metric.sourceRefs ?? [])
    .map((id) => byId.get(id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .slice(0, 50)
    .map((r) => {
      const p = r.payload as {
        questionText: string;
        engine: string;
        answerText: string;
        annotation: { mentioned: boolean; rank: number | null; citedDomains: string[] };
      };
      return {
        rawRecordId: r.id,
        collector: r.collector,
        fetchedAt: r.fetchedAt,
        confidenceLabel: r.confidenceLabel,
        question: p.questionText,
        engine: p.engine,
        excerpt: p.answerText.slice(0, 300),
        mentioned: p.annotation.mentioned,
        rank: p.annotation.rank,
        citedDomains: p.annotation.citedDomains,
      };
    });

  return NextResponse.json({
    metric: {
      moduleId,
      key: metric.key,
      dims: metric.dims ?? {},
      value: metric.value ?? null,
      confidenceLabel: metric.confidenceLabel,
    },
    sourceCount: (metric.sourceRefs ?? []).length,
    sources,
  });
}
