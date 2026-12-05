import { NextResponse } from "next/server";
import { getMetricTrend, listRuns } from "@/lib/db/repository";
import { dbHealth } from "@/lib/db/client";

/**
 * GET /api/trends?configId=…
 *
 * Cross-run trend + alert evaluation (US5.2). Trends are only meaningful once
 * two runs of the same config exist, so this says so explicitly rather than
 * drawing a one-point line and calling it a trend.
 */

/** Metrics worth watching round over round. */
const TRACKED = [
  { moduleId: "m1", key: "geo_score", label: "GEO 总分", unit: "score" },
  { moduleId: "m1", key: "ai_mention_rate", label: "AI 提及率", unit: "rate" },
  { moduleId: "m1", key: "official_cite_rate", label: "官网引用率", unit: "rate" },
  { moduleId: "m12", key: "category_keyword_ranked", label: "品类词上榜率", unit: "rate" },
] as const;

/** Spec alert: 出现率环比下降 > 10ppt. */
const MENTION_DROP_PPT = 10;

export async function GET(req: Request) {
  const health = await dbHealth();
  if (!health.ok) {
    return NextResponse.json(
      {
        error: "趋势需要持久化",
        reason: health.reason,
        hint: "跨 Run 趋势依赖历史运行记录, 无数据库时不可用",
      },
      { status: 503 },
    );
  }

  const configId = new URL(req.url).searchParams.get("configId");
  if (!configId) {
    return NextResponse.json({ error: "configId 为必填参数" }, { status: 400 });
  }

  const series = await Promise.all(
    TRACKED.map(async (t) => ({
      ...t,
      points: await getMetricTrend(configId, t.moduleId, t.key),
    })),
  );

  const runCount = Math.max(...series.map((s) => s.points.length), 0);

  const alerts: { severity: "warn" | "critical"; title: string; detail: string }[] = [];

  if (runCount >= 2) {
    const mention = series.find((s) => s.key === "ai_mention_rate");
    const pts = (mention?.points ?? []).filter((p) => p.value != null);
    if (pts.length >= 2) {
      const prev = pts[pts.length - 2].value!;
      const cur = pts[pts.length - 1].value!;
      const deltaPpt = (cur - prev) * 100;
      if (deltaPpt < -MENTION_DROP_PPT) {
        alerts.push({
          severity: "critical",
          title: `AI 提及率环比下降 ${Math.abs(deltaPpt).toFixed(1)} ppt`,
          detail: `上轮 ${(prev * 100).toFixed(0)}% → 本轮 ${(cur * 100).toFixed(0)}%. 超过 ${MENTION_DROP_PPT} ppt 告警阈值.`,
        });
      }
    }
  }

  return NextResponse.json({
    configId,
    runCount,
    // Honest about what a single run can and cannot show.
    comparable: runCount >= 2,
    note:
      runCount < 2
        ? "只有 1 轮运行, 趋势不成立 — 需要至少 2 轮同配置运行才能环比."
        : null,
    series,
    alerts,
    recentRuns: (await listRuns(10)).map((r) => ({
      id: r.id,
      status: r.status,
      createdAt: r.createdAt,
    })),
  });
}
