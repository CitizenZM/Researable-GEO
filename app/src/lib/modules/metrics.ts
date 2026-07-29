import type { VisibilityConfig, ConfidenceLabel } from "@/lib/config/schema";

/**
 * 指标数据字典 — exact formulas from 07_Appendix §2.
 *
 * Every function here is pure and deterministic (NFR-1 可复现).
 * Missing data returns `null`, never a fabricated default (NFR-2 no_fabrication).
 */

/** One annotated AI answer — the atom M1/M3 aggregate over. */
export interface AnswerAnnotation {
  questionId: string;
  engine: string;
  /** 是否被明确提及 */
  mentioned: boolean;
  /** 位次, 1-based. null when mentioned but unranked, or not mentioned. */
  rank: number | null;
  /** 是否引用了官方域名 (多 URL 只记一次) */
  officialCited: boolean;
  sentiment: "pos" | "neu" | "neg" | null;
  /** 该回答里按序出现的品牌 */
  brandsRanked: string[];
  citedDomains: string[];
  /** false when the collector failed — excluded from 有效回答数 denominators. */
  valid: boolean;
  rawRecordId?: string;
}

const pct = (n: number, d: number): number | null => (d === 0 ? null : n / d);

/** 有效回答数 — the canonical denominator. */
export function validAnswers(rows: AnswerAnnotation[]): AnswerAnnotation[] {
  return rows.filter((r) => r.valid);
}

/** ai_mention_rate = 被明确提及的回答数 / 有效回答数 ∈ [0,1] */
export function aiMentionRate(rows: AnswerAnnotation[]): number | null {
  const valid = validAnswers(rows);
  return pct(valid.filter((r) => r.mentioned).length, valid.length);
}

/** avg_rank = mean(被提及且可排序回答的位次), ≥1, 越小越靠前 */
export function avgRank(rows: AnswerAnnotation[]): number | null {
  const ranked = validAnswers(rows)
    .filter((r) => r.mentioned && r.rank != null)
    .map((r) => r.rank as number);
  if (ranked.length === 0) return null;
  return ranked.reduce((a, b) => a + b, 0) / ranked.length;
}

/** top3_when_mentioned = 被提及且前3的回答数 / 被提及回答数 */
export function top3WhenMentioned(rows: AnswerAnnotation[]): number | null {
  const mentioned = validAnswers(rows).filter((r) => r.mentioned);
  return pct(mentioned.filter((r) => r.rank != null && r.rank <= 3).length, mentioned.length);
}

/** top3_coverage = 进前3的回答数 / 有效回答数 */
export function top3Coverage(rows: AnswerAnnotation[]): number | null {
  const valid = validAnswers(rows);
  return pct(valid.filter((r) => r.mentioned && r.rank != null && r.rank <= 3).length, valid.length);
}

/** official_cite_rate = 引用官方域名的回答数 / 有效回答数 */
export function officialCiteRate(rows: AnswerAnnotation[]): number | null {
  const valid = validAnswers(rows);
  return pct(valid.filter((r) => r.officialCited).length, valid.length);
}

/** sentiment_dist — 仅对出现主品的回答计算 */
export function sentimentDist(
  rows: AnswerAnnotation[],
): { pos: number; neu: number; neg: number } | null {
  const mentioned = validAnswers(rows).filter((r) => r.mentioned && r.sentiment);
  if (mentioned.length === 0) return null;
  const c = { pos: 0, neu: 0, neg: 0 };
  for (const r of mentioned) c[r.sentiment as "pos" | "neu" | "neg"]++;
  const n = mentioned.length;
  return { pos: c.pos / n, neu: c.neu / n, neg: c.neg / n };
}

/**
 * sov = 主品被提及次数 / 赛道全品牌被提及总次数.
 * 限定赛道 — the universe is brand + configured competitors, not every string seen.
 */
export function sov(
  rows: AnswerAnnotation[],
  brandName: string,
  competitorNames: string[],
): number | null {
  const universe = new Set([brandName, ...competitorNames].map((s) => s.toLowerCase()));
  let brandHits = 0;
  let total = 0;
  for (const r of validAnswers(rows)) {
    for (const b of r.brandsRanked) {
      const k = b.toLowerCase();
      if (!universe.has(k)) continue;
      total++;
      if (k === brandName.toLowerCase()) brandHits++;
    }
  }
  return total === 0 ? null : brandHits / total;
}

/** funnel_layer_appearance = 该层被提及回答数 / 该层有效回答数. 分层不合并. */
export function funnelLayerAppearance(
  rows: AnswerAnnotation[],
  layerOf: (questionId: string) => string | undefined,
): Record<string, number | null> {
  const buckets: Record<string, AnswerAnnotation[]> = {};
  for (const r of validAnswers(rows)) {
    const layer = layerOf(r.questionId);
    if (!layer) continue;
    (buckets[layer] ??= []).push(r);
  }
  const out: Record<string, number | null> = {};
  for (const [layer, rs] of Object.entries(buckets)) out[layer] = aiMentionRate(rs);
  return out;
}

export interface GeoScoreBreakdown {
  appearanceScore: number;
  rankScore: number;
  sovScore: number;
  officialScore: number;
  total: number;
}

/**
 * geo_score = appearance(≤40) + rank(≤25) + sov(≤20) + official(≤15) ∈ [0,100]
 *   appearance_score = 40 × 购问出现率
 *   rank_score       = 25 × (1 − (avg_rank−1)/(maxRank−1))
 *   sov_score        = 20 × sov
 *   official_score   = 15 × official_cite_rate
 *
 * Components with no data contribute 0 and are surfaced in the breakdown, so a
 * low score from missing data is distinguishable from a low score from absence.
 */
export function geoScore(
  rows: AnswerAnnotation[],
  opts: {
    brandName: string;
    competitorNames: string[];
    weights: VisibilityConfig["weights"]["geo_score"];
    maxRank?: number;
  },
): GeoScoreBreakdown {
  const w = opts.weights;
  const maxRank = opts.maxRank ?? 10;

  const appearance = aiMentionRate(rows) ?? 0;
  const ar = avgRank(rows);
  const official = officialCiteRate(rows) ?? 0;
  const s = sov(rows, opts.brandName, opts.competitorNames) ?? 0;

  // Rank score is only meaningful when the brand was actually ranked somewhere.
  const rankNorm =
    ar == null || maxRank <= 1 ? 0 : Math.max(0, Math.min(1, 1 - (ar - 1) / (maxRank - 1)));

  const appearanceScore = w.appearance * appearance;
  const rankScore = w.rank * rankNorm;
  const sovScore = w.sov * s;
  const officialScore = w.official_cited * official;

  return {
    appearanceScore,
    rankScore,
    sovScore,
    officialScore,
    total: appearanceScore + rankScore + sovScore + officialScore,
  };
}

/** relative_mention_gap = 竞品 ai_mention_rate − 主品, in ppt. 正 = 竞品领先. */
export function relativeMentionGap(
  brandRate: number | null,
  competitorRate: number | null,
): number | null {
  if (brandRate == null || competitorRate == null) return null;
  return (competitorRate - brandRate) * 100;
}

/**
 * source_gap_score = 域名被引用次数 × (主品缺席 ? 1 : 0).
 * High score ⇒ a surface the AI trusts where the brand has no presence ⇒ 优先内容处方.
 */
export interface SourceGapEntry {
  domain: string;
  citations: number;
  brandAbsent: boolean;
  score: number;
}

export function sourceGap(
  rows: AnswerAnnotation[],
  officialDomains: string[],
): SourceGapEntry[] {
  const official = new Set(officialDomains.map((d) => d.toLowerCase().replace(/^www\./, "")));
  const counts = new Map<string, { citations: number; brandMentions: number }>();

  for (const r of validAnswers(rows)) {
    for (const d of r.citedDomains) {
      const dom = d.toLowerCase().replace(/^www\./, "");
      if (official.has(dom)) continue; // own domains are not a gap
      const e = counts.get(dom) ?? { citations: 0, brandMentions: 0 };
      e.citations++;
      if (r.mentioned) e.brandMentions++;
      counts.set(dom, e);
    }
  }

  return [...counts.entries()]
    .map(([domain, e]) => {
      const brandAbsent = e.brandMentions === 0;
      return { domain, citations: e.citations, brandAbsent, score: brandAbsent ? e.citations : 0 };
    })
    .sort((a, b) => b.score - a.score || b.citations - a.citations);
}

/**
 * 逐问矩阵 cell: full = 提及且进前3; part = 提及但靠后; none = 未提及.
 * Absent/failed collection returns undefined (renders as 未采集, not as 未提及).
 */
export function matrixCell(row: AnswerAnnotation | undefined): "full" | "part" | "none" | undefined {
  if (!row || !row.valid) return undefined;
  if (!row.mentioned) return "none";
  return row.rank != null && row.rank <= 3 ? "full" : "part";
}

/** M2 四态: 100%→承接 / 50-99%→局部 / 1-49%→部分 / 0%→零 */
export function mindwordState(rate: number | null): "承接" | "局部" | "部分" | "零" | null {
  if (rate == null) return null;
  if (rate >= 1) return "承接";
  if (rate >= 0.5) return "局部";
  if (rate > 0) return "部分";
  return "零";
}

/**
 * ICE = √月搜量 × 卖点相关度 × 意图权重 × 可攻性. 越高越先打.
 * volume=null ⇒ null (不补造), caller marks the metric `estimated`.
 */
export function ice(opts: {
  monthlyVolume: number | null;
  uspRelevance: number; // [0,1]
  intentWeight: number;
  attackability: number; // [0,1]
}): number | null {
  if (opts.monthlyVolume == null) return null;
  return (
    Math.sqrt(Math.max(0, opts.monthlyVolume)) *
    opts.uspRelevance *
    opts.intentWeight *
    opts.attackability
  );
}

/** lost_demand = Σ 主品未上榜品类词的月搜量. 覆盖缺口货币化. */
export function lostDemand(
  keywords: { monthlyVolume: number | null; brandRanked: boolean }[],
): { value: number; confidence: ConfidenceLabel; missingVolume: number } {
  let value = 0;
  let missingVolume = 0;
  for (const k of keywords) {
    if (k.brandRanked) continue;
    if (k.monthlyVolume == null) missingVolume++;
    else value += k.monthlyVolume;
  }
  // If any volume was unknown the total is a floor, not a measurement.
  return { value, confidence: missingVolume > 0 ? "estimated" : "measured", missingVolume };
}

/** domain_occupancy = 某域名出现在 N 词前 M 名的次数 */
export function domainOccupancy(
  serpRows: { term: string; domains: string[] }[],
  topM = 10,
): { domain: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of serpRows) {
    for (const d of row.domains.slice(0, topM)) {
      const dom = d.toLowerCase().replace(/^www\./, "");
      counts.set(dom, (counts.get(dom) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count);
}

/** retention_rate = 有效编辑内容数 / 唯一文章数 (四层漏斗后) — M9 */
export function retentionRate(unique: number, kept: number): number | null {
  return unique === 0 ? null : kept / unique;
}

/**
 * lag_corr — Pearson(发稿量7日滚动, shift(下游, lag)) for lag 0..maxLag, argmax by |r|.
 * Returns null when the series is too short to be meaningful (M6 degrades to snapshot).
 */
export function laggedPearson(
  driver: number[],
  outcome: number[],
  maxLag = 14,
): { lag: number; r: number; series: { lag: number; r: number }[] } | null {
  const series: { lag: number; r: number }[] = [];
  for (let lag = 0; lag <= maxLag; lag++) {
    const a = driver.slice(0, driver.length - lag);
    const b = outcome.slice(lag);
    const n = Math.min(a.length, b.length);
    if (n < 3) continue;
    const r = pearson(a.slice(0, n), b.slice(0, n));
    if (r != null) series.push({ lag, r });
  }
  if (series.length === 0) return null;
  const peak = series.reduce((best, cur) => (Math.abs(cur.r) > Math.abs(best.r) ? cur : best));
  return { lag: peak.lag, r: peak.r, series };
}

export function pearson(x: number[], y: number[]): number | null {
  const n = x.length;
  if (n < 2 || y.length !== n) return null;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? null : num / den;
}

/** bsr_delta = (旧BSR − 新BSR)/旧BSR. 正 = 改善. */
export function bsrDelta(oldBsr: number | null, newBsr: number | null): number | null {
  if (oldBsr == null || newBsr == null || oldBsr === 0) return null;
  return (oldBsr - newBsr) / oldBsr;
}

/** kol_concentration = Top1播放 / 全部达人播放和 — M7 */
export function kolConcentration(views: number[]): number | null {
  if (views.length === 0) return null;
  const total = views.reduce((a, b) => a + b, 0);
  return total === 0 ? null : Math.max(...views) / total;
}
