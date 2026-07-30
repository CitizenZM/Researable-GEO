import { desc, eq, and } from "drizzle-orm";
import { getDb } from "./client";
import * as t from "./schema";
import type { VisibilityConfig } from "@/lib/config/schema";
import type { RunOutput } from "@/lib/orchestrator/run";
import type { PrescriptionStatus } from "@/lib/modules/x2-prescriptions";

/**
 * Persistence for runs and configs.
 *
 * Every function returns `null`/`[]` when no database is configured rather than
 * throwing — the app is designed to work without one, and a page render must
 * never crash because persistence is absent.
 */

export async function saveConfig(
  config: VisibilityConfig,
  name?: string,
): Promise<string | null> {
  const db = getDb();
  if (!db) return null;

  const [row] = await db
    .insert(t.config)
    .values({
      name: name ?? config.brand.name,
      category: config.category.name,
      market: config.category.market,
      payload: config,
    })
    .returning({ id: t.config.id });

  return row?.id ?? null;
}

export async function listConfigs(limit = 50) {
  const db = getDb();
  if (!db) return [];
  return db.select().from(t.config).orderBy(desc(t.config.createdAt)).limit(limit);
}

export async function getConfig(id: string) {
  const db = getDb();
  if (!db) return null;
  const [row] = await db.select().from(t.config).where(eq(t.config.id, id)).limit(1);
  return row ?? null;
}

/**
 * Persist a completed run in one transaction.
 *
 * Raw-record ids are rewritten to their database uuids and every `source_refs`
 * entry is remapped, otherwise lineage would point at in-memory ids that no
 * longer resolve — a metric you cannot trace back is worse than no metric.
 */
export async function saveRun(
  out: RunOutput,
  configId: string,
): Promise<string | null> {
  const db = getDb();
  if (!db) return null;

  return db.transaction(async (tx) => {
    const [runRow] = await tx
      .insert(t.run)
      .values({
        configId,
        mode: out.config.meta.run_mode,
        status: out.status,
        startedAt: out.startedAt,
        finishedAt: out.finishedAt,
        error: out.warnings.length > 0 ? out.warnings.join("\n") : null,
      })
      .returning({ id: t.run.id });

    const runId = runRow.id;

    // Raw records first — their new ids are what source_refs must point at.
    const idMap = new Map<string, string>();
    if (out.rawRecords.length > 0) {
      const inserted = await tx
        .insert(t.rawRecord)
        .values(
          out.rawRecords.map((r) => ({
            runId,
            collector: r.collector,
            sourceType: r.sourceType,
            key: r.key,
            payload: r.payload,
            fetchedAt: r.fetchedAt,
            confidenceLabel: r.confidenceLabel,
          })),
        )
        .returning({ id: t.rawRecord.id });

      out.rawRecords.forEach((r, i) => {
        if (inserted[i]) idMap.set(r.id, inserted[i].id);
      });
    }

    const remap = (refs: string[] | undefined): string[] =>
      (refs ?? []).map((r) => idMap.get(r)).filter((v): v is string => Boolean(v));

    const metrics = [...out.modules.values()].flatMap((m) =>
      m.metrics.map((metric) => ({
        runId,
        moduleId: metric.moduleId,
        key: metric.key,
        dims: metric.dims ?? {},
        // numeric columns take strings in drizzle-postgres
        value: metric.value == null ? null : String(metric.value),
        valueJson: metric.valueJson ?? null,
        confidenceLabel: metric.confidenceLabel!,
        sourceRefs: remap(metric.sourceRefs),
      })),
    );
    if (metrics.length > 0) await tx.insert(t.metric).values(metrics);

    const findings = [...out.modules.values()].flatMap((m) =>
      m.findings.map((f) => ({
        runId,
        moduleId: f.moduleId,
        title: f.title,
        statement: f.statement,
        evidence: f.evidence ?? [],
        confidenceLabel: f.confidenceLabel!,
        severity: f.severity ?? "info",
      })),
    );
    if (findings.length > 0) await tx.insert(t.finding).values(findings);

    if (out.prescriptions.length > 0) {
      await tx.insert(t.prescription).values(
        out.prescriptions.map((p) => ({
          runId,
          action: p.action,
          targetSurface: p.targetSurface,
          sourceModule: p.sourceModules.join("+"),
          priority: String(p.priority),
          dualEngine: p.dualEngine,
          evidence: p.evidence,
          status: p.status,
        })),
      );
    }

    return runId;
  });
}

export async function listRuns(limit = 50) {
  const db = getDb();
  if (!db) return [];
  return db.select().from(t.run).orderBy(desc(t.run.createdAt)).limit(limit);
}

export async function getRun(id: string) {
  const db = getDb();
  if (!db) return null;
  const [row] = await db.select().from(t.run).where(eq(t.run.id, id)).limit(1);
  return row ?? null;
}

export async function getRunMetrics(runId: string) {
  const db = getDb();
  if (!db) return [];
  return db.select().from(t.metric).where(eq(t.metric.runId, runId));
}

export async function getRunFindings(runId: string) {
  const db = getDb();
  if (!db) return [];
  return db.select().from(t.finding).where(eq(t.finding.runId, runId));
}

export async function getRunPrescriptions(runId: string) {
  const db = getDb();
  if (!db) return [];
  return db
    .select()
    .from(t.prescription)
    .where(eq(t.prescription.runId, runId))
    .orderBy(desc(t.prescription.priority));
}

export async function updatePrescriptionStatus(
  id: string,
  status: PrescriptionStatus,
): Promise<boolean> {
  const db = getDb();
  if (!db) return false;
  const rows = await db
    .update(t.prescription)
    .set({ status })
    .where(eq(t.prescription.id, id))
    .returning({ id: t.prescription.id });
  return rows.length > 0;
}

/** Resolve a metric's source_refs back to raw records — US3.2 lineage. */
export async function getLineage(metricId: string) {
  const db = getDb();
  if (!db) return null;

  const [m] = await db.select().from(t.metric).where(eq(t.metric.id, metricId)).limit(1);
  if (!m) return null;

  const refs = (m.sourceRefs ?? []) as string[];
  if (refs.length === 0) return { metric: m, sources: [] };

  const all = await db.select().from(t.rawRecord).where(eq(t.rawRecord.runId, m.runId));
  const wanted = new Set(refs);
  return { metric: m, sources: all.filter((r) => wanted.has(r.id)) };
}

/**
 * Cross-run trend for one metric key — the basis for recurring monitoring.
 * Only same-dims points are comparable, so the caller passes the exact dims.
 */
export async function getMetricTrend(
  configId: string,
  moduleId: string,
  key: string,
): Promise<{ runId: string; createdAt: Date; value: number | null }[]> {
  const db = getDb();
  if (!db) return [];

  const rows = await db
    .select({
      runId: t.run.id,
      createdAt: t.run.createdAt,
      value: t.metric.value,
    })
    .from(t.metric)
    .innerJoin(t.run, eq(t.metric.runId, t.run.id))
    .where(
      and(
        eq(t.run.configId, configId),
        eq(t.metric.moduleId, moduleId),
        eq(t.metric.key, key),
      ),
    )
    .orderBy(t.run.createdAt);

  return rows.map((r) => ({
    runId: r.runId,
    createdAt: r.createdAt,
    value: r.value == null ? null : Number(r.value),
  }));
}
