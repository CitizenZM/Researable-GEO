import type { ConfidenceLabel, VisibilityConfig } from "@/lib/config/schema";

/**
 * IntegrityValidator — NFR-2 硬约束 (X4).
 *
 * These are enforcement points, not documentation. A metric or finding that
 * violates them is rejected or downgraded before it can reach the UI.
 *
 * 6 enforcement points (03_Data_Workflow §7):
 *  1. 入库校验 — every metric/finding needs confidence_label + source_refs
 *  2. 口径校验 — metrics with different dims must not be summed
 *  3. 因果校验 — |r| < threshold rewrites causal language to correlational
 *  4. 语料校验 — mismatched corpus types force a disclaimer
 *  5. 缺失校验 — missing data is labeled, never defaulted
 *  6. 呈现校验 — L5 must render a confidence label, else error
 */

export interface MetricDraft {
  moduleId: string;
  key: string;
  dims?: Record<string, string>;
  value?: number | null;
  valueJson?: unknown;
  confidenceLabel?: ConfidenceLabel;
  sourceRefs?: string[];
  /** Set when the underlying source was not collected at all. */
  notCollected?: boolean;
  notCollectedReason?: string;
}

export interface FindingDraft {
  moduleId: string;
  title: string;
  statement: string;
  evidence?: unknown[];
  confidenceLabel?: ConfidenceLabel;
  severity?: "info" | "warn" | "critical";
  /** Correlation coefficient backing a causal claim, if any. */
  correlationR?: number;
  /** Corpus types being compared, e.g. ["self_pr", "organic_media"]. */
  corpusTypes?: string[];
}

export class IntegrityViolation extends Error {
  constructor(
    message: string,
    readonly point: number,
    readonly subject: string,
  ) {
    super(`[IntegrityValidator P${point}] ${subject}: ${message}`);
    this.name = "IntegrityViolation";
  }
}

/** Causal verbs that must be softened when correlation is weak. */
const CAUSAL_REWRITES: [RegExp, string][] = [
  [/导致/g, "与…同步"],
  [/带动/g, "与…同步变化"],
  [/驱动/g, "与…相关"],
  [/造成/g, "与…同步"],
  [/使得/g, "同期出现"],
  [/\bcaused?\b/gi, "co-occurred with"],
  [/\bdrove\b/gi, "moved together with"],
  [/\bdrives\b/gi, "correlates with"],
  [/\bled to\b/gi, "coincided with"],
];

export class IntegrityValidator {
  private readonly rThreshold: number;
  private readonly noFabrication: boolean;

  constructor(config: Pick<VisibilityConfig, "integrity_rules">) {
    this.rThreshold = config.integrity_rules.causation_r_threshold;
    this.noFabrication = config.integrity_rules.no_fabrication;
  }

  /**
   * Point 1 + 5: every metric must be labeled and sourced. Missing data is
   * admitted as `estimated` + notCollected, never silently zero-filled.
   */
  validateMetric(m: MetricDraft): Required<Pick<MetricDraft, "confidenceLabel" | "sourceRefs">> & MetricDraft {
    const subject = `${m.moduleId}.${m.key}`;

    if (m.notCollected) {
      // Point 5: a not-collected metric carries no value at all.
      if (this.noFabrication && (m.value != null || m.valueJson != null)) {
        throw new IntegrityViolation(
          "标记为未采集但带有数值 — 禁止用默认值当证据",
          5,
          subject,
        );
      }
      return {
        ...m,
        value: null,
        valueJson: null,
        confidenceLabel: "estimated",
        sourceRefs: m.sourceRefs ?? [],
      };
    }

    if (!m.confidenceLabel) {
      throw new IntegrityViolation("缺少 confidence_label, 拒绝入库", 1, subject);
    }
    // Point 1: a real measurement must point at the raw records it came from.
    if (
      (m.confidenceLabel === "real" || m.confidenceLabel === "measured") &&
      (!m.sourceRefs || m.sourceRefs.length === 0)
    ) {
      throw new IntegrityViolation(
        `confidence=${m.confidenceLabel} 但 source_refs 为空, 无法回溯`,
        1,
        subject,
      );
    }

    return { ...m, confidenceLabel: m.confidenceLabel, sourceRefs: m.sourceRefs ?? [] };
  }

  /**
   * Point 2: refuse to aggregate metrics whose dims disagree — different
   * parsing/dedup granularity means the sum is meaningless.
   */
  assertSameBasis(metrics: MetricDraft[], dimKeys: string[]): void {
    if (metrics.length < 2) return;
    for (const key of dimKeys) {
      const seen = new Set(metrics.map((m) => m.dims?.[key] ?? "<unset>"));
      if (seen.size > 1) {
        throw new IntegrityViolation(
          `跨口径求和被拒绝: dim "${key}" 取值不一致 (${[...seen].join(", ")})`,
          2,
          metrics.map((m) => `${m.moduleId}.${m.key}`).join("+"),
        );
      }
    }
  }

  /**
   * Point 3 + 4: soften causal language under a weak correlation, and attach a
   * disclaimer when the compared corpora are not like-for-like.
   */
  validateFinding(f: FindingDraft): FindingDraft & { confidenceLabel: ConfidenceLabel } {
    const subject = `${f.moduleId}: ${f.title}`;

    if (!f.confidenceLabel) {
      throw new IntegrityViolation("缺少 confidence_label, 拒绝入库", 1, subject);
    }

    let statement = f.statement;
    const notes: string[] = [];

    // Point 3 — correlation is not causation below the configured threshold.
    if (f.correlationR != null && Math.abs(f.correlationR) < this.rThreshold) {
      for (const [re, replacement] of CAUSAL_REWRITES) {
        statement = statement.replace(re, replacement);
      }
      notes.push(
        `相关·非因果 (|r|=${Math.abs(f.correlationR).toFixed(2)} < ${this.rThreshold})`,
      );
    }

    // Point 4 — comparing self-published PR against organic media is not like-for-like.
    if (f.corpusTypes && new Set(f.corpusTypes).size > 1) {
      notes.push(`语料口径不一致 (${[...new Set(f.corpusTypes)].join(" vs ")}), 比较仅供参考`);
    }

    if (notes.length > 0) {
      statement = `${statement}\n\n⚠ ${notes.join("; ")}`;
    }

    return { ...f, statement, confidenceLabel: f.confidenceLabel };
  }

  /**
   * Point 6: called by the render layer. A panel that cannot show provenance
   * must fail loudly rather than present an unlabeled number as fact.
   */
  assertRenderable(m: { confidenceLabel?: string | null; key?: string }): asserts m is {
    confidenceLabel: string;
    key?: string;
  } {
    if (!m.confidenceLabel) {
      throw new IntegrityViolation(
        "渲染时缺少可信度标签",
        6,
        m.key ?? "<unknown metric>",
      );
    }
  }

  get causationThreshold(): number {
    return this.rThreshold;
  }
}
