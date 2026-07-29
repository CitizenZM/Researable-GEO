import type { LLMClient } from "@/lib/llm/client";
import type { VisibilityConfig } from "@/lib/config/schema";

/**
 * L3 清洗层 — the four-layer funnel (03_Data_Workflow §3).
 *
 *   unique → keyword_match → domain_blacklist → semantic_llm → dedup
 *
 * This is the integrity moat: competitor 声量 comparisons are meaningless
 * unless both sides pass through the *same* filter. Every stage records what
 * it removed and why, so the funnel itself is auditable.
 */

export type CleanStage =
  | "unique"
  | "keyword_match"
  | "domain_blacklist"
  | "semantic_llm"
  | "dedup";

export interface Document {
  id: string;
  url: string;
  domain: string;
  title: string;
  text: string;
  publishedAt?: Date;
}

export interface StageLog {
  stage: CleanStage;
  inCount: number;
  outCount: number;
  removed: number;
  /** A sample of concrete removals, so a reviewer can spot over-filtering. */
  reasonSamples: { id: string; url: string; reason: string }[];
}

export interface CleanResult {
  brandScope: string;
  corpus: Document[];
  log: StageLog[];
  /** Docs the LLM stage could not judge — kept, never silently dropped. */
  unclassified: Document[];
  retentionRate: number | null;
}

const SAMPLE_LIMIT = 5;

/** Wildcard-aware blacklist match: "*.local-tv-station.*" etc. */
export function matchesBlacklist(domain: string, patterns: string[]): string | null {
  const d = domain.toLowerCase().replace(/^www\./, "");
  for (const raw of patterns) {
    const p = raw.toLowerCase().trim();
    if (!p) continue;
    if (p.includes("*")) {
      const re = new RegExp(
        "^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$",
      );
      if (re.test(d)) return raw;
    } else if (d === p || d.endsWith(`.${p}`)) {
      return raw;
    }
  }
  return null;
}

/** Layer ①: does the document mention the category at all? */
export function matchesCategory(doc: Document, terms: string[]): boolean {
  if (terms.length === 0) return true; // no filter configured — do not invent one
  const hay = `${doc.title} ${doc.text}`.toLowerCase();
  return terms.some((t) => hay.includes(t.toLowerCase()));
}

/**
 * Layer ④: near-duplicate detection for syndicated press coverage.
 * Normalised title + domain-independent, because syndication reprints the same
 * headline across many outlets — counting those as distinct 声量 is the single
 * biggest source of inflated competitor numbers.
 */
export function dedupKey(doc: Document): string {
  return doc.title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface CleanOptions {
  brandScope: string;
  categoryTerms: string[];
  config: Pick<VisibilityConfig, "domain_blacklist">;
  llm?: LLMClient;
  /** Subject passed to the semantic classifier, e.g. "TV / 电视品类". */
  semanticSubject?: string;
  /** Batch size for the LLM stage (spec: 50). */
  batchSize?: number;
}

export async function cleanCorpus(
  docs: Document[],
  opts: CleanOptions,
): Promise<CleanResult> {
  const log: StageLog[] = [];
  const unclassified: Document[] = [];

  const record = (
    stage: CleanStage,
    inDocs: Document[],
    outDocs: Document[],
    reasons: Map<string, string>,
  ) => {
    const kept = new Set(outDocs.map((d) => d.id));
    const removedDocs = inDocs.filter((d) => !kept.has(d.id));
    log.push({
      stage,
      inCount: inDocs.length,
      outCount: outDocs.length,
      removed: removedDocs.length,
      reasonSamples: removedDocs.slice(0, SAMPLE_LIMIT).map((d) => ({
        id: d.id,
        url: d.url,
        reason: reasons.get(d.id) ?? "未记录",
      })),
    });
  };

  // ---- ① unique (by URL) ----
  const seenUrl = new Set<string>();
  const uniqueReasons = new Map<string, string>();
  const unique = docs.filter((d) => {
    const key = d.url.toLowerCase();
    if (seenUrl.has(key)) {
      uniqueReasons.set(d.id, "同一 URL 重复抓取");
      return false;
    }
    seenUrl.add(key);
    return true;
  });
  record("unique", docs, unique, uniqueReasons);
  const originalUnique = unique.length;

  // ---- ② keyword_match ----
  const kwReasons = new Map<string, string>();
  const kwMatched = unique.filter((d) => {
    if (matchesCategory(d, opts.categoryTerms)) return true;
    kwReasons.set(d.id, "未出现品类词, 判为无关品类");
    return false;
  });
  record("keyword_match", unique, kwMatched, kwReasons);

  // ---- ③ domain_blacklist ----
  const blReasons = new Map<string, string>();
  const blFiltered = kwMatched.filter((d) => {
    const hit = matchesBlacklist(d.domain, opts.config.domain_blacklist);
    if (hit) {
      blReasons.set(d.id, `域名命中黑名单规则 "${hit}"`);
      return false;
    }
    return true;
  });
  record("domain_blacklist", kwMatched, blFiltered, blReasons);

  // ---- ④ semantic_llm ----
  let semantic = blFiltered;
  const semReasons = new Map<string, string>();

  if (opts.llm && opts.semanticSubject && blFiltered.length > 0) {
    const batchSize = opts.batchSize ?? 50;
    const kept: Document[] = [];

    for (let i = 0; i < blFiltered.length; i += batchSize) {
      const batch = blFiltered.slice(i, i + batchSize);
      const verdicts = await Promise.all(
        batch.map(async (d) => {
          try {
            const v = await opts.llm!.classifyRelevance(
              `${d.title}\n\n${d.text}`,
              opts.semanticSubject!,
            );
            return { doc: d, relevant: v.relevant, reason: v.reason, failed: false };
          } catch {
            // NFR-5: an LLM failure must never delete evidence. Keep the doc,
            // flag it, and let the reviewer see the funnel could not judge it.
            return { doc: d, relevant: true, reason: "LLM 判定失败", failed: true };
          }
        }),
      );

      for (const v of verdicts) {
        if (v.failed) unclassified.push(v.doc);
        if (v.relevant) kept.push(v.doc);
        else semReasons.set(v.doc.id, `语义判定不相关: ${v.reason}`);
      }
    }
    semantic = kept;
  }
  record("semantic_llm", blFiltered, semantic, semReasons);

  // ---- ⑤ dedup (syndication) ----
  const seenTitle = new Map<string, Document>();
  const dedupReasons = new Map<string, string>();
  const deduped: Document[] = [];
  for (const d of semantic) {
    const key = dedupKey(d);
    const prior = seenTitle.get(key);
    if (prior) {
      dedupReasons.set(d.id, `与 ${prior.domain} 同标题转载`);
      continue;
    }
    seenTitle.set(key, d);
    deduped.push(d);
  }
  record("dedup", semantic, deduped, dedupReasons);

  return {
    brandScope: opts.brandScope,
    corpus: deduped,
    log,
    unclassified,
    retentionRate: originalUnique === 0 ? null : deduped.length / originalUnique,
  };
}
