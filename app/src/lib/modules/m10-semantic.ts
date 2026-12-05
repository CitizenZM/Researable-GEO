import type { AnalysisModule, ModuleResult, RunContext, SuggestionDraft } from "./base";
import { notCollected } from "./base";
import type { AdjectiveHit } from "@/lib/llm/client";
import type { MetricDraft, FindingDraft } from "@/lib/integrity/validator";
import type { ConfidenceLabel } from "@/lib/config/schema";

/**
 * M10 · 语义战场.
 *
 * Answers "what words does the market actually use about each brand, and where
 * does our vocabulary fail to overlap with the category's".
 *
 * 同口径前提: M10 reads ONLY the corpus M9's four-layer funnel produced. Running
 * word frequency over raw records would compare a deduped brand corpus against a
 * competitor corpus still full of syndicated reprints, and the reprints' shared
 * headline would dominate the term list — a measurement artefact, not a finding.
 * Hence `requires = ["m9"]` and a hard refusal when M9 did not run.
 *
 * ⚠ 语料不对称 (the constraint that shapes every comparison here): the brand's
 * corpus is largely self-published PR — copy the brand wrote about itself. The
 * competitors' corpus is organic media monitoring — copy other people wrote
 * about them. Those are different speech acts. "Our adjectives are more positive
 * than theirs" is therefore not a finding about market perception; it is a
 * finding about who held the pen. Every cross-brand finding below carries
 * `corpusTypes: ["self_pr", "organic_media"]` so the IntegrityValidator (point 4)
 * appends the disclaimer rather than letting the comparison read as like-for-like.
 */

/** Documents as they survive M9's funnel. */
interface CleanDoc {
  id: string;
  domain: string;
  title: string;
  text: string;
}

interface CleanScope {
  brandScope: string;
  corpusSize: number;
  retentionRate: number | null;
  corpus?: CleanDoc[];
}

/**
 * 停用词表 — a deliberately plain English stopword list.
 *
 * WHAT THIS CATCHES: high-frequency function words (articles, prepositions,
 * auxiliaries, pronouns) that would otherwise occupy every top-term slot, plus
 * the boilerplate verbs PR copy leans on ("announces", "launches").
 *
 * WHAT THIS DOES NOT CATCH — and callers must read the output with this in mind:
 *  · Inflection. "screen" and "screens" count as two distinct terms; there is no
 *    stemmer or lemmatiser here.
 *  · Multi-word concepts. "mini led" splits into "mini" + "led", so a term list
 *    cannot be read as a concept list.
 *  · Non-space-delimited languages. Tokenisation splits on Unicode
 *    non-letter/digit boundaries, which does not segment Chinese or Japanese —
 *    a CJK corpus would yield one giant token per run of characters.
 *  · Negation and scope. "not bright" contributes "bright"; frequency carries no
 *    polarity, which is why sentiment is computed separately and adjectives are
 *    polarity-tagged rather than inferred from counts.
 *  · Brand/entity names are NOT stopped, deliberately — how often a corpus names
 *    its own subject is itself signal about self-published copy.
 *
 * This is word counting, not NLP. Metrics derived from it are labelled
 * `estimated` for exactly that reason.
 */
const STOPWORDS = new Set([
  // articles / determiners
  "a", "an", "the", "this", "that", "these", "those", "some", "any", "each", "every",
  "no", "all", "both", "either", "neither", "such", "own", "same", "other", "another",
  // pronouns
  "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them",
  "my", "your", "his", "its", "our", "their", "mine", "yours", "theirs",
  "who", "whom", "whose", "which", "what", "whatever", "itself", "themselves",
  // prepositions / conjunctions
  "of", "in", "on", "at", "to", "for", "with", "without", "by", "from", "up", "down",
  "out", "off", "over", "under", "into", "onto", "about", "above", "below", "between",
  "through", "during", "before", "after", "again", "further", "than", "then", "once",
  "and", "or", "but", "nor", "so", "yet", "if", "because", "while", "as", "until",
  // auxiliaries / common verbs
  "is", "are", "was", "were", "be", "been", "being", "am", "do", "does", "did", "doing",
  "have", "has", "had", "having", "will", "would", "shall", "should", "can", "could",
  "may", "might", "must", "get", "gets", "got", "make", "makes", "made", "said", "says",
  // adverbs / fillers
  "not", "very", "too", "just", "only", "also", "more", "most", "much", "many",
  "here", "there", "when", "where", "why", "how", "now", "still", "even", "well",
  "s", "t", "don", "doesn", "isn", "aren", "wasn", "weren", "won", "re", "ve", "ll", "d", "m",
  // PR boilerplate — these are how a press release opens, not what it is about
  "announces", "announced", "announcement", "launches", "launched", "launch",
  "introduces", "introduced", "unveils", "unveiled", "today", "new", "available",
  "company", "press", "release", "release", "brand", "update", "lineup",
]);

/** Terms shorter than this are noise ("tv" is the notable exception, kept below). */
const MIN_TERM_LENGTH = 3;
/** Category acronyms worth keeping despite being short. */
const SHORT_TERM_ALLOWLIST = new Set(["tv", "4k", "8k", "hz", "hd", "ai"]);

/**
 * Tokenise on Unicode non-word boundaries, lowercase, drop stopwords and pure
 * numbers. See the STOPWORDS comment for the documented limits of this approach.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => {
      if (!t) return false;
      if (STOPWORDS.has(t)) return false;
      if (/^\d+$/.test(t)) return false; // bare numbers carry no term meaning
      return t.length >= MIN_TERM_LENGTH || SHORT_TERM_ALLOWLIST.has(t);
    });
}

/**
 * 情感词典 — a small, explicit polarity lexicon.
 *
 * A lexicon count is not sentiment analysis: it cannot see negation, sarcasm,
 * comparatives ("brighter than"), or clause scope. It is used because it is
 * auditable — every classification traces to a listed word — and every metric it
 * feeds is labelled `estimated`. A document with no lexicon hit is counted
 * neutral, which is the honest default (absence of evaluative words), not an
 * inference that the writer felt neutral.
 */
const POSITIVE_LEXICON = new Set([
  "best", "great", "excellent", "impressive", "stunning", "bright", "vibrant",
  "sharp", "smooth", "fast", "premium", "flagship", "accurate", "reliable",
  "affordable", "value", "recommended", "love", "beautiful", "crisp", "superb",
  "outstanding", "solid", "improved", "praised", "leading", "wins", "strong",
]);

const NEGATIVE_LEXICON = new Set([
  "poor", "bad", "worst", "disappointing", "dim", "washed", "blurry", "laggy",
  "slow", "expensive", "overpriced", "cheap", "flimsy", "buggy", "glitchy",
  "defective", "broken", "failed", "complaint", "complaints", "returned",
  "refund", "issue", "issues", "problem", "problems", "dull", "noisy", "weak",
]);

/**
 * 形容词表 — evaluative adjectives worth tracking as占位 in the category.
 * Used only when no `llm.extractAdjectives` is wired; the module says which path
 * ran and labels heuristic output `estimated`.
 */
const ADJECTIVE_LEXICON: { adjective: string; polarity: "pos" | "neu" | "neg" }[] = [
  { adjective: "bright", polarity: "pos" },
  { adjective: "dim", polarity: "neg" },
  { adjective: "vibrant", polarity: "pos" },
  { adjective: "accurate", polarity: "pos" },
  { adjective: "smooth", polarity: "pos" },
  { adjective: "blurry", polarity: "neg" },
  { adjective: "sharp", polarity: "pos" },
  { adjective: "washed", polarity: "neg" },
  { adjective: "premium", polarity: "pos" },
  { adjective: "cheap", polarity: "neg" },
  { adjective: "affordable", polarity: "neu" },
  { adjective: "expensive", polarity: "neg" },
  { adjective: "reliable", polarity: "pos" },
  { adjective: "flimsy", polarity: "neg" },
  { adjective: "immersive", polarity: "pos" },
  { adjective: "matte", polarity: "neu" },
  { adjective: "glossy", polarity: "neu" },
  { adjective: "thin", polarity: "neu" },
  { adjective: "loud", polarity: "neu" },
  { adjective: "quiet", polarity: "neu" },
];

/** How many top terms to report per scope. */
const TOP_TERMS = 15;

/**
 * Corpus provenance for the integrity gate. The brand's side is self-authored
 * PR; the competitors' side is what independent media published.
 */
export const CORPUS_TYPE_BRAND = "self_pr";
export const CORPUS_TYPE_COMPETITOR = "organic_media";

interface ScopeAnalysis {
  brandScope: string;
  docCount: number;
  refs: string[];
  terms: { term: string; count: number; share: number }[];
  sentiment: { pos: number; neu: number; neg: number };
  adjectives: AdjectiveHit[];
}

export class M10SemanticModule implements AnalysisModule {
  readonly id = "m10";
  readonly name = "语义战场";
  readonly requires = ["m9"];

  async analyze(ctx: RunContext): Promise<ModuleResult> {
    const { config } = ctx;
    const m9 = ctx.upstream.get("m9");

    if (!m9 || m9.notCollected) {
      return notCollected(
        this.id,
        "M9 清洗未运行, M10 语义战场无同口径语料 — 直接对原始记录做词频会把转载稿的同一标题当成高频语义, 得出的是抓取伪影而非市场用词. 需先跑通四层清洗.",
      );
    }

    const scopes = (m9.data?.cleanResults as CleanScope[] | undefined) ?? [];
    const withCorpus = scopes.filter((s) => (s.corpus?.length ?? 0) > 0);

    if (withCorpus.length === 0) {
      return notCollected(
        this.id,
        "M9 清洗后语料为空 (四层过滤未留下任何文档), M10 词频/情感/形容词均无输入.",
      );
    }

    // Word counting + a lexicon are heuristics over text, never measurements of
    // perception. Everything M10 emits is therefore `estimated`.
    const confidence: ConfidenceLabel = "estimated";

    const llmAdjectives = typeof ctx.llm?.extractAdjectives === "function";

    // ---- Per-scope analysis ----
    const analyses: ScopeAnalysis[] = [];

    for (const scope of withCorpus) {
      const docs = scope.corpus ?? [];
      const refs = docs.map((d) => d.id);

      // ---- 词频 ----
      const counts = new Map<string, number>();
      let totalTokens = 0;
      for (const d of docs) {
        for (const tok of tokenize(`${d.title} ${d.text}`)) {
          counts.set(tok, (counts.get(tok) ?? 0) + 1);
          totalTokens++;
        }
      }
      const terms = [...counts.entries()]
        .map(([term, count]) => ({
          term,
          count,
          share: totalTokens === 0 ? 0 : count / totalTokens,
        }))
        .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
        .slice(0, TOP_TERMS);

      // ---- 情感结构 (document-level lexicon vote) ----
      let pos = 0;
      let neg = 0;
      let neu = 0;
      for (const d of docs) {
        const toks = tokenize(`${d.title} ${d.text}`);
        const p = toks.filter((t) => POSITIVE_LEXICON.has(t)).length;
        const n = toks.filter((t) => NEGATIVE_LEXICON.has(t)).length;
        // A tie (including 0-0) is neutral — no lexicon evidence either way.
        if (p > n) pos++;
        else if (n > p) neg++;
        else neu++;
      }
      const denom = docs.length;
      const sentiment = { pos: pos / denom, neu: neu / denom, neg: neg / denom };

      // ---- 形容词 ----
      let adjectives: AdjectiveHit[];
      if (llmAdjectives) {
        try {
          adjectives = await ctx.llm.extractAdjectives!({
            texts: docs.map((d) => `${d.title}. ${d.text}`),
            subject: `${config.category.name} 品类, 主体: ${scope.brandScope}`,
            maxAdjectives: 20,
          });
        } catch {
          // NFR-5: an LLM failure degrades to the documented lexicon rather than
          // dropping the dimension entirely.
          adjectives = lexiconAdjectives(docs);
        }
      } else {
        adjectives = lexiconAdjectives(docs);
      }

      analyses.push({
        brandScope: scope.brandScope,
        docCount: docs.length,
        refs,
        terms,
        sentiment,
        adjectives,
      });
    }

    // ---- Metrics ----
    const metrics: MetricDraft[] = [];

    for (const a of analyses) {
      // dims carry brand_scope AND term: two scopes' counts are over different
      // corpora of different sizes and must never be summed into a category total.
      for (const t of a.terms) {
        metrics.push({
          moduleId: this.id,
          key: "word_frequency",
          dims: { brand_scope: a.brandScope, term: t.term },
          value: t.count,
          confidenceLabel: confidence,
          sourceRefs: a.refs,
        });
      }

      metrics.push({
        moduleId: this.id,
        key: "sentiment_struct",
        dims: { brand_scope: a.brandScope },
        valueJson: a.sentiment,
        confidenceLabel: confidence,
        sourceRefs: a.refs,
      });

      for (const adj of a.adjectives) {
        metrics.push({
          moduleId: this.id,
          key: "adjective_hits",
          dims: { brand_scope: a.brandScope, adjective: adj.adjective },
          value: adj.count,
          confidenceLabel: confidence,
          sourceRefs: a.refs,
        });
      }
    }

    // ---- Findings ----
    const findings: FindingDraft[] = [];
    const brand = analyses.find((a) => a.brandScope === config.brand.name);
    const competitors = analyses.filter((a) => a.brandScope !== config.brand.name);

    const corpusNote = `本品语料以自发稿 (self_pr) 为主, 竞品语料来自第三方媒体监测 (organic_media). 两者是不同的言语行为 — 前者是品牌写自己, 后者是别人写品牌. 任何跨主体的用词/情感差异首先反映"谁在执笔", 其次才可能反映市场认知.`;

    findings.push({
      moduleId: this.id,
      title: "语义分析口径说明",
      statement: `${corpusNote} 词频基于简易分词与停用词表 (无词形归并、不识别复合概念、不处理否定), 情感基于可审计词典投票 — 全部指标标记为 estimated.`,
      confidenceLabel: confidence,
      severity: "info",
    });

    // ---- 用词缺口: which category terms competitors own that the brand does not ----
    if (brand && competitors.length > 0) {
      const brandTerms = new Set(brand.terms.map((t) => t.term));
      const compTermCounts = new Map<string, number>();
      for (const c of competitors) {
        for (const t of c.terms) {
          if (brandTerms.has(t.term)) continue;
          compTermCounts.set(t.term, (compTermCounts.get(t.term) ?? 0) + t.count);
        }
      }
      const gapTerms = [...compTermCounts.entries()]
        .map(([term, count]) => ({ term, count }))
        .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
        .slice(0, 10);

      if (gapTerms.length > 0) {
        findings.push({
          moduleId: this.id,
          title: "竞品占位、本品缺席的用词",
          statement: `${gapTerms
            .map((t) => `「${t.term}」(${t.count}次)`)
            .join("、")} 在竞品语料的高频词里, 在本品前 ${TOP_TERMS} 高频词中完全不出现. 这些是竞品正在定义品类叙事的词 — 本品没有参与这些词的语义争夺.`,
          confidenceLabel: confidence,
          severity: "warn",
          // 跨主体比较 — 语料口径不同, validator 会追加免责声明.
          corpusTypes: [CORPUS_TYPE_BRAND, CORPUS_TYPE_COMPETITOR],
          evidence: gapTerms,
        });
      }

      // ---- 情感结构对比 ----
      const avgCompPos =
        competitors.reduce((a, c) => a + c.sentiment.pos, 0) / competitors.length;
      const avgCompNeg =
        competitors.reduce((a, c) => a + c.sentiment.neg, 0) / competitors.length;

      findings.push({
        moduleId: this.id,
        title: "情感结构跨主体对比",
        statement: `本品语料正面占比 ${Math.round(brand.sentiment.pos * 100)}%、负面 ${Math.round(brand.sentiment.neg * 100)}%; 竞品均值正面 ${Math.round(avgCompPos * 100)}%、负面 ${Math.round(avgCompNeg * 100)}%. ${
          brand.sentiment.pos > avgCompPos
            ? "本品语料更正面 — 但自发稿天然不会写自己的缺点, 这个差值最可能是执笔方差异而非口碑优势."
            : "本品语料的正面占比并未高于竞品, 考虑到本品语料以自发稿为主, 这是一个值得追问的信号."
        }`,
        confidenceLabel: confidence,
        severity: brand.sentiment.pos > avgCompPos ? "info" : "warn",
        // 跨主体比较 — 语料口径不同, validator 会追加免责声明.
        corpusTypes: [CORPUS_TYPE_BRAND, CORPUS_TYPE_COMPETITOR],
        evidence: [
          { scope: brand.brandScope, ...brand.sentiment },
          ...competitors.map((c) => ({ scope: c.brandScope, ...c.sentiment })),
        ],
      });

      // ---- 形容词占位对比 ----
      const brandAdj = new Set(brand.adjectives.map((a) => a.adjective));
      const compOnlyAdj = [
        ...new Set(
          competitors.flatMap((c) =>
            c.adjectives.filter((a) => !brandAdj.has(a.adjective)).map((a) => a.adjective),
          ),
        ),
      ].slice(0, 10);

      if (compOnlyAdj.length > 0) {
        findings.push({
          moduleId: this.id,
          title: "竞品独占的评价形容词",
          statement: `${compOnlyAdj.map((a) => `「${a}」`).join("、")} 出现在竞品语料的评价词里而本品语料中没有. 形容词是品类的评价坐标轴 — 竞品占住的轴, 买家会拿来衡量所有品牌, 包括本品.`,
          confidenceLabel: confidence,
          severity: "warn",
          // 跨主体比较 — 语料口径不同, validator 会追加免责声明.
          corpusTypes: [CORPUS_TYPE_BRAND, CORPUS_TYPE_COMPETITOR],
          evidence: compOnlyAdj.map((a) => ({ adjective: a })),
        });
      }
    } else if (!brand) {
      findings.push({
        moduleId: this.id,
        title: "本品清洗后语料为空",
        statement: `M9 清洗后 ${config.brand.name} 名下无留存文档, 因此无法做任何跨主体用词对比 — 只报告竞品侧的单边词频.`,
        confidenceLabel: confidence,
        severity: "warn",
      });
    }

    findings.push({
      moduleId: this.id,
      title: llmAdjectives ? "形容词由语义抽取生成" : "形容词由词典匹配生成",
      statement: llmAdjectives
        ? "形容词维度调用了语义抽取器, 覆盖词典外的表达."
        : "本轮未接入语义抽取器, 形容词维度按内置评价词典匹配 — 只能命中词典内的词, 词典外的真实表达 (行业新词、口语说法) 一律漏检. 该维度的绝对数量应读作下限.",
      confidenceLabel: confidence,
      severity: llmAdjectives ? "info" : "warn",
    });

    // ---- Suggestions ----
    const suggestions: SuggestionDraft[] = [];
    if (brand && competitors.length > 0) {
      const brandTerms = new Set(brand.terms.map((t) => t.term));
      const gaps = competitors
        .flatMap((c) => c.terms.filter((t) => !brandTerms.has(t.term)))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);

      for (const g of gaps) {
        suggestions.push({
          action: `在自有内容与投放中显式承接「${g.term}」语义 (竞品语料出现 ${g.count} 次, 本品零占位)`,
          targetSurface: g.term,
          sourceModule: this.id,
          priority: g.count,
          // Owning a term in copy raises both citability and search relevance.
          dualEngine: true,
          evidence: `competitor_word_frequency=${g.count}, brand=0`,
        });
      }
    }

    return {
      moduleId: this.id,
      metrics,
      findings,
      displayHints: [
        { component: "KpiRow", dataKey: "kpis" },
        { component: "DataTable", title: "各主体高频词", dataKey: "wordFreq" },
        { component: "StackedBar", title: "情感结构", dataKey: "sentimentStruct" },
        { component: "DataTable", title: "评价形容词", dataKey: "adjectives" },
      ],
      suggestions,
      data: {
        confidence,
        qualifier: `${analyses.length}主体·清洗后语料·${llmAdjectives ? "语义抽取" : "词典匹配"}`,
        kpis: [
          {
            label: "分析主体数",
            value: String(analyses.length),
            sub: "均基于 M9 同口径语料",
            accent: "br",
          },
          {
            label: "本品语料量",
            value: brand ? String(brand.docCount) : "未采集",
            sub: brand ? `前 ${brand.terms.length} 高频词` : "清洗后为空",
            accent: "bl",
          },
          {
            label: "本品正面占比",
            value: brand ? `${Math.round(brand.sentiment.pos * 100)}%` : "未采集",
            sub: "词典投票·estimated",
            accent: "gr",
          },
          {
            label: "形容词维度",
            value: llmAdjectives ? "语义抽取" : "词典匹配",
            sub: llmAdjectives ? "覆盖词典外表达" : "仅命中词典内词",
            accent: llmAdjectives ? "gr" : "rd",
          },
        ],
        wordFreq: analyses.flatMap((a) =>
          a.terms.map((t) => ({
            brandScope: a.brandScope,
            term: t.term,
            count: t.count,
            share: Number((t.share * 100).toFixed(2)),
          })),
        ),
        sentimentStruct: analyses.map((a) => ({
          brandScope: a.brandScope,
          pos: a.sentiment.pos,
          neu: a.sentiment.neu,
          neg: a.sentiment.neg,
          docCount: a.docCount,
        })),
        adjectives: analyses.flatMap((a) =>
          a.adjectives.map((adj) => ({
            brandScope: a.brandScope,
            adjective: adj.adjective,
            count: adj.count,
            polarity: adj.polarity,
          })),
        ),
        corpusNote,
      },
    };
  }
}

/** Documented fallback: count lexicon adjectives that literally appear. */
function lexiconAdjectives(docs: CleanDoc[]): AdjectiveHit[] {
  const counts = new Map<string, number>();
  for (const d of docs) {
    for (const tok of tokenize(`${d.title} ${d.text}`)) {
      if (counts.has(tok) || ADJECTIVE_LEXICON.some((a) => a.adjective === tok)) {
        counts.set(tok, (counts.get(tok) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .map(([adjective, count]) => ({
      adjective,
      count,
      polarity:
        ADJECTIVE_LEXICON.find((a) => a.adjective === adjective)?.polarity ?? ("neu" as const),
    }))
    .sort((a, b) => b.count - a.count || a.adjective.localeCompare(b.adjective));
}
