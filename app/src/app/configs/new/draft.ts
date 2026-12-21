import { DEMO_CONFIG } from '@/lib/config/demo';
import type { VisibilityConfig } from '@/lib/config/schema';

/**
 * Wizard draft state.
 *
 * Numbers are held as strings because a half-typed number ("17.") is not a
 * number yet, and clearing a field must not silently become 0. `toConfig`
 * performs the one conversion, so validateConfig always sees the real shape.
 */

export interface SkuDraft {
  sku: string;
  tier: string;
  asin: string;
  bestbuy_sku: string;
  price: string;
  core_usp: string;
  target_scene: string;
}

export interface CompetitorDraft {
  name: string;
  domains: string[];
  skus: string[];
  tier: string;
  role_note: string;
}

export interface MindwordDraft {
  name: string;
  intent_type: string;
  funnel_layer: string;
  seed_queries: string[];
}

export interface QuestionDraft {
  id: string;
  text: string;
  funnel_layer: string;
  mindword_class: string;
  same_stage_competitors: string[];
}

export interface KeywordDraft {
  term: string;
  intent: string;
  mapped_usp: string;
  monthly_volume: string;
  volume_confidence: string;
}

export interface AiEngineDraft {
  name: string;
  type: string;
  collector: string;
}

export interface ConfigDraft {
  brand: {
    name: string;
    official_domains: string[];
    brand_tech_terms: string[];
    product_skus: SkuDraft[];
  };
  competitors: CompetitorDraft[];
  category: {
    name: string;
    market: string;
    currency: string;
    price_bands: string[];
    spec_axes: string[];
    authority_sources: string[];
    must_include_channels: string[];
  };
  mindword_taxonomy: MindwordDraft[];
  question_set: QuestionDraft[];
  keyword_set: KeywordDraft[];
  channels: {
    ecom_marketplaces: string[];
    communities: string[];
    video_platforms: string[];
    pr_sources: string[];
  };
  ai_engines: AiEngineDraft[];
  weights: {
    appearance: string;
    rank: string;
    sov: string;
    official_cited: string;
  };
  domain_blacklist: string[];
}

export function emptyDraft(): ConfigDraft {
  return {
    brand: { name: '', official_domains: [], brand_tech_terms: [], product_skus: [] },
    competitors: [],
    category: {
      name: '',
      market: '',
      currency: 'USD',
      price_bands: [],
      spec_axes: [],
      authority_sources: [],
      must_include_channels: [],
    },
    mindword_taxonomy: [],
    question_set: [],
    keyword_set: [],
    channels: {
      ecom_marketplaces: [],
      communities: [],
      video_platforms: [],
      pr_sources: [],
    },
    ai_engines: [],
    weights: { appearance: '40', rank: '25', sov: '20', official_cited: '15' },
    domain_blacklist: [],
  };
}

export function emptySku(): SkuDraft {
  return {
    sku: '',
    tier: 'mid',
    asin: '',
    bestbuy_sku: '',
    price: '',
    core_usp: '',
    target_scene: '',
  };
}

export function emptyCompetitor(): CompetitorDraft {
  return { name: '', domains: [], skus: [], tier: '', role_note: '' };
}

export function emptyMindword(): MindwordDraft {
  return {
    name: '',
    intent_type: 'generic',
    funnel_layer: 'category_discovery',
    seed_queries: [],
  };
}

export function emptyQuestion(index: number): QuestionDraft {
  return {
    id: `Q${String(index + 1).padStart(2, '0')}`,
    text: '',
    funnel_layer: 'category_discovery',
    mindword_class: '',
    same_stage_competitors: [],
  };
}

export function emptyKeyword(): KeywordDraft {
  return {
    term: '',
    intent: 'commercial',
    mapped_usp: '',
    monthly_volume: '',
    volume_confidence: 'estimated',
  };
}

export function emptyAiEngine(): AiEngineDraft {
  return { name: '', type: 'web_retrieval', collector: 'api' };
}

/** 「载入样例配置」 — turns DEMO_CONFIG back into editable draft form. */
export function draftFromConfig(config: VisibilityConfig): ConfigDraft {
  return {
    brand: {
      name: config.brand.name,
      official_domains: [...config.brand.official_domains],
      brand_tech_terms: [...config.brand.brand_tech_terms],
      product_skus: config.brand.product_skus.map((s) => ({
        sku: s.sku,
        tier: s.tier,
        asin: s.asin ?? '',
        bestbuy_sku: s.bestbuy_sku ?? '',
        price: s.price === undefined ? '' : String(s.price),
        core_usp: s.core_usp ?? '',
        target_scene: s.target_scene ?? '',
      })),
    },
    competitors: config.competitors.map((c) => ({
      name: c.name,
      domains: [...c.domains],
      skus: [...c.skus],
      tier: c.tier ?? '',
      role_note: c.role_note ?? '',
    })),
    category: {
      name: config.category.name,
      market: config.category.market,
      currency: config.category.currency,
      price_bands: [...config.category.price_bands],
      spec_axes: [...config.category.spec_axes],
      authority_sources: [...config.category.category_special_rules.authority_sources],
      must_include_channels: [
        ...config.category.category_special_rules.must_include_channels,
      ],
    },
    mindword_taxonomy: config.mindword_taxonomy.map((m) => ({
      name: m.name,
      intent_type: m.intent_type,
      funnel_layer: m.funnel_layer,
      seed_queries: [...m.seed_queries],
    })),
    question_set: config.question_set.map((q) => ({
      id: q.id,
      text: q.text,
      funnel_layer: q.funnel_layer,
      mindword_class: q.mindword_class ?? '',
      same_stage_competitors: [...q.same_stage_competitors],
    })),
    keyword_set: config.keyword_set.map((k) => ({
      term: k.term,
      intent: k.intent,
      mapped_usp: k.mapped_usp ?? '',
      monthly_volume: k.monthly_volume === null ? '' : String(k.monthly_volume),
      volume_confidence: k.volume_confidence,
    })),
    channels: {
      ecom_marketplaces: [...config.channels.ecom_marketplaces],
      communities: [...config.channels.communities],
      video_platforms: [...config.channels.video_platforms],
      pr_sources: [...config.channels.pr_sources],
    },
    ai_engines: config.ai_engines.map((e) => ({
      name: e.name,
      type: e.type,
      collector: e.collector,
    })),
    weights: {
      appearance: String(config.weights.geo_score.appearance),
      rank: String(config.weights.geo_score.rank),
      sov: String(config.weights.geo_score.sov),
      official_cited: String(config.weights.geo_score.official_cited),
    },
    domain_blacklist: [...config.domain_blacklist],
  };
}

export function demoDraft(): ConfigDraft {
  return draftFromConfig(DEMO_CONFIG);
}

/** Blank optional string → undefined, so Zod's `.optional()` applies. */
function opt(v: string): string | undefined {
  const t = v.trim();
  return t.length > 0 ? t : undefined;
}

/** Blank/invalid numeric string → undefined rather than a fabricated 0. */
function optNum(v: string): number | undefined {
  const t = v.trim();
  if (t.length === 0) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

function num(v: string, fallback: number): number {
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Assemble the draft into the object validateConfig checks and /api/runs
 * receives. Deliberately returns `unknown`: the draft may not be a valid
 * config yet, and pretending otherwise would defeat the validation step.
 */
export function toConfig(draft: ConfigDraft): unknown {
  return {
    meta: { run_mode: 'one_shot', locale: 'en-US' },
    brand: {
      name: draft.brand.name.trim(),
      official_domains: draft.brand.official_domains,
      brand_tech_terms: draft.brand.brand_tech_terms,
      product_skus: draft.brand.product_skus.map((s) => ({
        sku: s.sku.trim(),
        tier: s.tier,
        asin: opt(s.asin),
        bestbuy_sku: opt(s.bestbuy_sku),
        price: optNum(s.price),
        core_usp: opt(s.core_usp),
        target_scene: opt(s.target_scene),
      })),
    },
    competitors: draft.competitors.map((c) => ({
      name: c.name.trim(),
      domains: c.domains,
      skus: c.skus,
      tier: opt(c.tier),
      role_note: opt(c.role_note),
    })),
    category: {
      name: draft.category.name.trim(),
      market: draft.category.market.trim(),
      currency: draft.category.currency.trim() || 'USD',
      price_bands: draft.category.price_bands,
      spec_axes: draft.category.spec_axes,
      category_special_rules: {
        authority_sources: draft.category.authority_sources,
        must_include_channels: draft.category.must_include_channels,
      },
    },
    mindword_taxonomy: draft.mindword_taxonomy.map((m) => ({
      name: m.name.trim(),
      intent_type: m.intent_type,
      funnel_layer: m.funnel_layer,
      seed_queries: m.seed_queries,
    })),
    question_set: draft.question_set.map((q) => ({
      id: q.id.trim(),
      text: q.text.trim(),
      funnel_layer: q.funnel_layer,
      mindword_class: opt(q.mindword_class),
      same_stage_competitors: q.same_stage_competitors,
    })),
    ai_engines: draft.ai_engines.map((e) => ({
      name: e.name.trim(),
      type: e.type,
      collector: e.collector,
    })),
    keyword_set: draft.keyword_set.map((k) => ({
      term: k.term.trim(),
      intent: k.intent,
      mapped_usp: opt(k.mapped_usp),
      monthly_volume: optNum(k.monthly_volume) ?? null,
      volume_confidence: k.volume_confidence,
    })),
    channels: {
      ecom_marketplaces: draft.channels.ecom_marketplaces,
      communities: draft.channels.communities,
      video_platforms: draft.channels.video_platforms,
      pr_sources: draft.channels.pr_sources,
    },
    weights: {
      geo_score: {
        appearance: num(draft.weights.appearance, 40),
        rank: num(draft.weights.rank, 25),
        sov: num(draft.weights.sov, 20),
        official_cited: num(draft.weights.official_cited, 15),
      },
    },
    domain_blacklist: draft.domain_blacklist,
  };
}

/** Which wizard step (1-based) owns a given schema path, for error routing. */
export function stepForPath(path: string): number {
  if (path.startsWith('brand')) return 1;
  if (path.startsWith('competitors')) return 2;
  if (path.startsWith('category')) return 3;
  if (path.startsWith('mindword_taxonomy')) return 4;
  if (path.startsWith('question_set') || path.startsWith('keyword_set')) return 5;
  return 6;
}
