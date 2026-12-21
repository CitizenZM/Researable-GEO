import type { ModuleResult, SuggestionDraft } from "./base";

/**
 * X2 · 处方生成器.
 *
 * Normalises every module's suggestions into one ranked, de-duplicated action
 * list. Dual-engine actions (one asset that earns both a Google rank and an AI
 * citation) sort above single-engine ones at comparable priority.
 */

export type PrescriptionStatus = "todo" | "in_progress" | "done" | "dropped";

export interface Prescription {
  id: string;
  action: string;
  targetSurface: string | null;
  sourceModule: string;
  /** Contributing modules after merge — evidence that several signals converge. */
  sourceModules: string[];
  priority: number;
  dualEngine: boolean;
  evidence: string | null;
  status: PrescriptionStatus;
}

/** Merge key: same surface + same intent ⇒ one action, not several. */
function mergeKey(s: SuggestionDraft): string {
  return (s.targetSurface ?? s.action).toLowerCase().trim();
}

export function generatePrescriptions(modules: Map<string, ModuleResult>): Prescription[] {
  const merged = new Map<string, Prescription & { seen: Set<string> }>();

  for (const [, mod] of modules) {
    for (const s of mod.suggestions) {
      const key = mergeKey(s);
      const existing = merged.get(key);

      if (existing) {
        // Convergence across modules is itself a signal — keep the strongest
        // priority and remember every module that pointed here.
        existing.priority = Math.max(existing.priority, s.priority);
        existing.dualEngine = existing.dualEngine || Boolean(s.dualEngine);
        existing.seen.add(s.sourceModule);
        if (s.evidence && existing.evidence && !existing.evidence.includes(s.evidence)) {
          existing.evidence = `${existing.evidence}; ${s.evidence}`;
        }
        // Prefer the more specific phrasing when one action subsumes another.
        if (s.action.length > existing.action.length) existing.action = s.action;
      } else {
        merged.set(key, {
          id: `presc-${merged.size + 1}`,
          action: s.action,
          targetSurface: s.targetSurface ?? null,
          sourceModule: s.sourceModule,
          sourceModules: [],
          priority: s.priority,
          dualEngine: Boolean(s.dualEngine),
          evidence: s.evidence ?? null,
          status: "todo",
          seen: new Set([s.sourceModule]),
        });
      }
    }
  }

  return [...merged.values()]
    .map(({ seen, ...p }) => ({
      ...p,
      sourceModules: [...seen].sort(),
      // Cross-module convergence earns a boost proportional to how many
      // independent signals landed on the same surface.
      priority: p.priority * (1 + 0.25 * (seen.size - 1)),
    }))
    .sort((a, b) => {
      // Dual-engine first at comparable priority, then by priority.
      if (a.dualEngine !== b.dualEngine) return a.dualEngine ? -1 : 1;
      return b.priority - a.priority;
    })
    .map((p, i) => ({ ...p, id: `presc-${i + 1}`, priority: Number(p.priority.toFixed(1)) }));
}

/** CSV export for US4.3. */
export function prescriptionsToCsv(rows: Prescription[]): string {
  const header = ["动作", "目标surface", "来源模块", "优先级", "双引擎", "支撑证据", "状态"];
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = rows.map((p) =>
    [
      escape(p.action),
      escape(p.targetSurface ?? ""),
      escape(p.sourceModules.join("+")),
      String(p.priority),
      p.dualEngine ? "是" : "否",
      escape(p.evidence ?? ""),
      p.status,
    ].join(","),
  );
  return [header.join(","), ...lines].join("\n");
}
