import Anthropic from "@anthropic-ai/sdk";

/**
 * LLMClient — cross-cutting abstraction (02_System_Design §7).
 *
 * Standardises the "semantic cleaning / sentiment / clustering / adjectives"
 * black boxes into reusable, auditable tasks. Every judgment is traceable back
 * into metric.source_refs.
 */

export const MODEL = "claude-sonnet-5";

export interface AnswerAnnotationResult {
  mentioned: boolean;
  rank: number | null;
  officialCited: boolean;
  sentiment: "pos" | "neu" | "neg" | null;
  brandsRanked: string[];
  citedDomains: string[];
}

export interface RelevanceVerdict {
  relevant: boolean;
  reason: string;
}

/** One VOC theme recovered from a review corpus (M11). */
export interface TopicCluster {
  /** Short human-readable theme label, e.g. "运动拖影". */
  topic: string;
  /** Ids of the input documents assigned to this theme. */
  memberIds: string[];
  /** Whether the theme reads as praise, complaint, or neither. */
  polarity: "pos" | "neu" | "neg";
}

/** One evaluative adjective recovered from a corpus (M10). */
export interface AdjectiveHit {
  adjective: string;
  count: number;
  polarity: "pos" | "neu" | "neg";
}

export interface LLMClient {
  /** L4 M1: annotate a raw AI answer against the subject brand. */
  annotateAnswer(input: {
    answerText: string;
    brandName: string;
    officialDomains: string[];
    knownBrands: string[];
  }): Promise<AnswerAnnotationResult>;

  /** L3 semantic layer: is this document actually about the subject? */
  classifyRelevance(text: string, subject: string): Promise<RelevanceVerdict>;

  /** Simulates an AI engine answering a buyer question (see AIEngineCollector). */
  answerAsEngine(input: {
    question: string;
    engineName: string;
    category: string;
    market: string;
  }): Promise<{ text: string; citedDomains: string[] }>;

  /** Approximates a Google SERP for a keyword (see SerpCollector). */
  simulateSerp(input: {
    term: string;
    market: string;
    category: string;
    brandName: string;
  }): Promise<{ domains: string[]; paa: string[]; features: string[] }>;

  /**
   * L4 M11 VOC: group free-text reviews into recurring themes.
   *
   * Optional on the interface on purpose. A run without a real provider (sample
   * run, offline analysis) has no clusterer, and M11 must degrade to its
   * documented keyword-bucket heuristic and relabel the affected metrics
   * `estimated` — not fail, and not present a heuristic as a model output.
   * Callers therefore guard with `typeof llm?.clusterTopics === "function"`.
   */
  clusterTopics?(input: {
    docs: { id: string; text: string }[];
    subject: string;
    maxTopics?: number;
  }): Promise<TopicCluster[]>;

  /**
   * L4 M10: extract the evaluative adjectives a corpus actually uses about a
   * subject. Optional for the same reason as `clusterTopics` — M10 falls back to
   * a documented adjective lexicon and says which path ran.
   */
  extractAdjectives?(input: {
    texts: string[];
    subject: string;
    maxAdjectives?: number;
  }): Promise<AdjectiveHit[]>;
}

function extractJson(text: string): unknown {
  // Models sometimes wrap JSON in prose or fences; take the outermost object.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error(`No JSON object in LLM response: ${text.slice(0, 200)}`);
  return JSON.parse(candidate.slice(start, end + 1));
}

function normaliseDomain(d: string): string {
  return d
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0]
    .trim();
}

export class ClaudeProvider implements LLMClient {
  private readonly client: Anthropic;

  constructor(apiKey = process.env.ANTHROPIC_API_KEY) {
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
    this.client = new Anthropic({ apiKey });
  }

  private async json<T>(system: string, user: string, maxTokens = 1500): Promise<T> {
    const res = await this.client.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    return extractJson(text) as T;
  }

  async annotateAnswer(input: {
    answerText: string;
    brandName: string;
    officialDomains: string[];
    knownBrands: string[];
  }): Promise<AnswerAnnotationResult> {
    const system = [
      "You are a precise annotator for brand-visibility analysis.",
      "Given an AI assistant's answer to a shopping question, extract structured facts about how a target brand appears.",
      "Report only what the text actually says. Never infer a mention that is not present.",
      "Respond with a single JSON object and no other prose.",
    ].join(" ");

    const user = `TARGET BRAND: ${input.brandName}
OFFICIAL DOMAINS: ${input.officialDomains.join(", ") || "(none)"}
KNOWN BRANDS IN THIS CATEGORY: ${input.knownBrands.join(", ")}

ANSWER TEXT:
"""
${input.answerText}
"""

Return JSON with exactly these fields:
{
  "mentioned": boolean,        // is TARGET BRAND explicitly named in the answer?
  "rank": number|null,         // its 1-based position among recommended products/brands; null if unranked or absent
  "officialCited": boolean,    // does the answer cite any OFFICIAL DOMAIN?
  "sentiment": "pos"|"neu"|"neg"|null,  // tone toward TARGET BRAND; null if not mentioned
  "brandsRanked": string[],    // all brands recommended, in the order they appear
  "citedDomains": string[]     // bare domains cited, e.g. "rtings.com"
}`;

    const raw = await this.json<AnswerAnnotationResult>(system, user);
    // Defensive normalisation — the downstream metrics assume these invariants.
    return {
      mentioned: Boolean(raw.mentioned),
      rank: typeof raw.rank === "number" && raw.rank >= 1 ? Math.round(raw.rank) : null,
      officialCited: Boolean(raw.officialCited),
      sentiment: raw.mentioned && raw.sentiment ? raw.sentiment : null,
      brandsRanked: Array.isArray(raw.brandsRanked) ? raw.brandsRanked.filter(Boolean) : [],
      citedDomains: Array.isArray(raw.citedDomains)
        ? [...new Set(raw.citedDomains.filter(Boolean).map(normaliseDomain))]
        : [],
    };
  }

  async classifyRelevance(text: string, subject: string): Promise<RelevanceVerdict> {
    const system =
      "You classify whether a document is genuinely about a subject. Respond with a single JSON object.";
    const user = `SUBJECT: ${subject}

DOCUMENT:
"""
${text.slice(0, 6000)}
"""

Return {"relevant": boolean, "reason": "<12 words or fewer>"}`;
    const raw = await this.json<RelevanceVerdict>(system, user, 300);
    return { relevant: Boolean(raw.relevant), reason: String(raw.reason ?? "") };
  }

  async answerAsEngine(input: {
    question: string;
    engineName: string;
    category: string;
    market: string;
  }): Promise<{ text: string; citedDomains: string[] }> {
    const system = [
      `You are simulating how the AI assistant "${input.engineName}" would answer a consumer shopping question`,
      `about ${input.category} in the ${input.market} market.`,
      "Answer naturally as that assistant would: recommend specific real products and brands in a ranked list,",
      "and cite the kinds of sources such an assistant typically cites.",
      "Then append a final line exactly of the form: SOURCES: domain1.com, domain2.com",
    ].join(" ");

    const res = await this.client.messages.create({
      model: MODEL,
      max_tokens: 1200,
      system,
      messages: [{ role: "user", content: input.question }],
    });

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");

    const m = text.match(/SOURCES:\s*(.+)$/im);
    const citedDomains = m
      ? [...new Set(m[1].split(",").map(normaliseDomain).filter(Boolean))]
      : [];

    return { text, citedDomains };
  }

  async simulateSerp(input: {
    term: string;
    market: string;
    category: string;
    brandName: string;
  }): Promise<{ domains: string[]; paa: string[]; features: string[] }> {
    const system = [
      "You approximate what a Google search results page looks like for a shopping query.",
      "List the domains that realistically rank in the organic top 10 for this term,",
      "the People-Also-Ask questions Google typically shows, and which SERP features appear.",
      "Report the landscape as it plausibly is — do not favour any particular brand.",
      "Respond with a single JSON object and no other prose.",
    ].join(" ");

    const user = `QUERY: ${input.term}
MARKET: ${input.market}
CATEGORY: ${input.category}

Return JSON:
{
  "domains": string[],   // bare domains, organic top 10, in rank order
  "paa": string[],       // People-Also-Ask questions, up to 6
  "features": string[]   // e.g. "featured_snippet", "shopping_pack", "video_carousel", "paa"
}`;

    const raw = await this.json<{ domains: string[]; paa: string[]; features: string[] }>(
      system,
      user,
      1200,
    );

    return {
      domains: Array.isArray(raw.domains)
        ? raw.domains.filter(Boolean).map(normaliseDomain).slice(0, 10)
        : [],
      paa: Array.isArray(raw.paa) ? raw.paa.filter(Boolean).slice(0, 6) : [],
      features: Array.isArray(raw.features) ? raw.features.filter(Boolean) : [],
    };
  }

  async clusterTopics(input: {
    docs: { id: string; text: string }[];
    subject: string;
    maxTopics?: number;
  }): Promise<TopicCluster[]> {
    const maxTopics = input.maxTopics ?? 8;
    const system = [
      "You group customer reviews into recurring themes (voice-of-customer clustering).",
      "A theme must be grounded in what the reviews actually say — never invent a theme to fill a slot.",
      "Assign each review to at most one theme; leave a review unassigned rather than forcing a poor fit.",
      "Respond with a single JSON object and no other prose.",
    ].join(" ");

    const corpus = input.docs
      .map((d) => `[${d.id}] ${d.text.replace(/\s+/g, " ").slice(0, 400)}`)
      .join("\n");

    const user = `SUBJECT: ${input.subject}
MAX THEMES: ${maxTopics}

REVIEWS (each prefixed by its id):
"""
${corpus.slice(0, 40000)}
"""

Return JSON:
{
  "topics": [
    {
      "topic": string,          // short theme label, <= 6 words
      "memberIds": string[],    // ids of reviews in this theme, from the list above
      "polarity": "pos"|"neu"|"neg"
    }
  ]
}`;

    const raw = await this.json<{ topics: TopicCluster[] }>(system, user, 2500);
    const validIds = new Set(input.docs.map((d) => d.id));

    return (Array.isArray(raw.topics) ? raw.topics : [])
      .map((t) => ({
        topic: String(t.topic ?? "").trim(),
        // Drop hallucinated ids so a topic share can never exceed the corpus.
        memberIds: Array.isArray(t.memberIds) ? t.memberIds.filter((id) => validIds.has(id)) : [],
        polarity: t.polarity === "pos" || t.polarity === "neg" ? t.polarity : ("neu" as const),
      }))
      .filter((t) => t.topic.length > 0 && t.memberIds.length > 0)
      .slice(0, maxTopics);
  }

  async extractAdjectives(input: {
    texts: string[];
    subject: string;
    maxAdjectives?: number;
  }): Promise<AdjectiveHit[]> {
    const maxAdjectives = input.maxAdjectives ?? 20;
    const system = [
      "You extract the evaluative adjectives a corpus actually uses about a subject.",
      "Count only adjectives that literally appear in the text. Do not paraphrase or add synonyms.",
      "Respond with a single JSON object and no other prose.",
    ].join(" ");

    const user = `SUBJECT: ${input.subject}
MAX ADJECTIVES: ${maxAdjectives}

CORPUS:
"""
${input.texts.join("\n").slice(0, 40000)}
"""

Return JSON:
{
  "adjectives": [
    { "adjective": string, "count": number, "polarity": "pos"|"neu"|"neg" }
  ]
}`;

    const raw = await this.json<{ adjectives: AdjectiveHit[] }>(system, user, 1500);

    return (Array.isArray(raw.adjectives) ? raw.adjectives : [])
      .map((a) => ({
        adjective: String(a.adjective ?? "").toLowerCase().trim(),
        count: typeof a.count === "number" && a.count > 0 ? Math.round(a.count) : 0,
        polarity: a.polarity === "pos" || a.polarity === "neg" ? a.polarity : ("neu" as const),
      }))
      .filter((a) => a.adjective.length > 0 && a.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, maxAdjectives);
  }
}

let cached: LLMClient | null = null;

export function getLLMClient(): LLMClient {
  if (!cached) cached = new ClaudeProvider();
  return cached;
}

/** Test seam — lets module tests inject a deterministic fake. */
export function setLLMClient(c: LLMClient | null): void {
  cached = c;
}
