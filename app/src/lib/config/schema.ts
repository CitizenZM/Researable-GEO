import { z } from "zod";

/**
 * L1 定义层 — BrandVisibilitySystemConfig
 *
 * Port of docs/system_docs/config.schema.json.
 * 核心不变式: 换品牌/品类 = 只改这份 config, L2–L5 算法零改动.
 */

// ---------- Enums (canonical, from 07_Appendix §4) ----------

export const FUNNEL_LAYERS = [
  "category_discovery",
  "pain_point",
  "attribute",
  "comparison",
  "brand_direct",
  "purchase",
] as const;
export const funnelLayerEnum = z.enum(FUNNEL_LAYERS);
export type FunnelLayer = z.infer<typeof funnelLayerEnum>;

export const INTENT_TYPES = [
  "brand_tech",
  "experience",
  "task",
  "price",
  "audience",
  "generic",
] as const;
export const intentTypeEnum = z.enum(INTENT_TYPES);

export const CONFIDENCE_LABELS = ["real", "measured", "sample", "estimated"] as const;
export const confidenceLabelEnum = z.enum(CONFIDENCE_LABELS);
export type ConfidenceLabel = z.infer<typeof confidenceLabelEnum>;

/** M2 心智词四态 */
export const MINDWORD_STATES = ["承接", "局部", "部分", "零"] as const;
export const mindwordStateEnum = z.enum(MINDWORD_STATES);
export type MindwordState = z.infer<typeof mindwordStateEnum>;

/** M1 逐问矩阵单元格 */
export const MATRIX_CELLS = ["full", "part", "none"] as const;
export const matrixCellEnum = z.enum(MATRIX_CELLS);
export type MatrixCell = z.infer<typeof matrixCellEnum>;

export const KEYWORD_INTENTS = [
  "informational",
  "commercial",
  "transactional",
  "navigational",
] as const;
export const keywordIntentEnum = z.enum(KEYWORD_INTENTS);
export type KeywordIntent = z.infer<typeof keywordIntentEnum>;

// NOTE: brand SKU tier and competitor tier have deliberately different enums
// (per config.schema.json — brand has "entry", competitor has "substitute").
export const brandTierEnum = z.enum(["flagship", "mid", "entry", "vertical"]);
export const competitorTierEnum = z.enum(["flagship", "mid", "vertical", "substitute"]);

export const aiEngineTypeEnum = z.enum(["web_retrieval", "training_knowledge"]);
export const aiEngineCollectorEnum = z.enum(["api", "browser", "web_search_approx"]);
export const runModeEnum = z.enum(["one_shot", "recurring"]);

// ---------- Sub-objects ----------

export const productSkuSchema = z.object({
  sku: z.string().min(1),
  tier: brandTierEnum,
  asin: z.string().optional(),
  bestbuy_sku: z.string().optional(),
  price: z.number().nonnegative().optional(),
  core_usp: z.string().optional(),
  target_scene: z.string().optional(),
});

export const brandSchema = z.object({
  name: z.string().min(1),
  official_domains: z.array(z.string().min(1)).min(1),
  brand_tech_terms: z.array(z.string()).default([]),
  product_skus: z.array(productSkuSchema).default([]),
});

export const competitorSchema = z.object({
  name: z.string().min(1),
  domains: z.array(z.string().min(1)).min(1),
  skus: z.array(z.string()).default([]),
  tier: competitorTierEnum.optional(),
  role_note: z.string().optional(),
});

export const categorySchema = z.object({
  name: z.string().min(1),
  market: z.string().min(1),
  currency: z.string().default("USD"),
  price_bands: z.array(z.string()).default([]),
  spec_axes: z.array(z.string()).default([]),
  category_special_rules: z
    .object({
      authority_sources: z.array(z.string()).default([]),
      must_include_channels: z.array(z.string()).default([]),
    })
    .default({ authority_sources: [], must_include_channels: [] }),
});

export const mindwordSchema = z.object({
  name: z.string().min(1),
  intent_type: intentTypeEnum,
  funnel_layer: funnelLayerEnum,
  seed_queries: z.array(z.string()).default([]),
});

export const questionSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  funnel_layer: funnelLayerEnum,
  mindword_class: z.string().optional(),
  same_stage_competitors: z.array(z.string()).default([]),
});

export const aiEngineSchema = z.object({
  name: z.string().min(1),
  type: aiEngineTypeEnum,
  collector: aiEngineCollectorEnum.default("api"),
});

export const keywordSchema = z.object({
  term: z.string().min(1),
  intent: keywordIntentEnum,
  mapped_usp: z.string().optional(),
  monthly_volume: z.number().nonnegative().nullable().default(null),
  // Narrower than the general confidence enum by design: a search volume is
  // either a real figure from a paid source or an estimate. See config.schema.json.
  volume_confidence: z.enum(["real", "estimated"]).default("estimated"),
});

export const channelsSchema = z.object({
  ecom_marketplaces: z.array(z.string()).default([]),
  communities: z.array(z.string()).default([]),
  video_platforms: z.array(z.string()).default([]),
  pr_sources: z.array(z.string()).default([]),
});

/** 默认权重 (07_Appendix): geo_score 40/25/20/15 */
export const weightsSchema = z.object({
  geo_score: z
    .object({
      appearance: z.number().default(40),
      rank: z.number().default(25),
      sov: z.number().default(20),
      official_cited: z.number().default(15),
    })
    .default({ appearance: 40, rank: 25, sov: 20, official_cited: 15 }),
  ice: z
    .object({
      intent_weight: z
        .record(z.string(), z.number())
        .default({
          commercial: 1.0,
          transactional: 1.2,
          informational: 0.7,
          navigational: 0.4,
        }),
    })
    .default({
      intent_weight: {
        commercial: 1.0,
        transactional: 1.2,
        informational: 0.7,
        navigational: 0.4,
      },
    }),
});

/** X4 诚信规则 — 系统级硬约束, 非可选 */
export const integrityRulesSchema = z.object({
  causation_r_threshold: z.number().min(0).max(1).default(0.6),
  no_fabrication: z.boolean().default(true),
  confidence_labels: z.array(confidenceLabelEnum).default([...CONFIDENCE_LABELS]),
});

export const metaSchema = z.object({
  run_id: z.string().optional(),
  run_mode: runModeEnum.default("one_shot"),
  created_at: z.string().optional(),
  locale: z.string().default("en-US"),
});

// ---------- Root ----------

export const configSchema = z.object({
  meta: metaSchema.default({ run_mode: "one_shot", locale: "en-US" }),
  brand: brandSchema,
  competitors: z.array(competitorSchema).min(1),
  category: categorySchema,
  mindword_taxonomy: z.array(mindwordSchema).min(1),
  question_set: z.array(questionSchema).min(1),
  ai_engines: z.array(aiEngineSchema).min(1),
  keyword_set: z.array(keywordSchema).default([]),
  channels: channelsSchema,
  weights: weightsSchema.default({
    geo_score: { appearance: 40, rank: 25, sov: 20, official_cited: 15 },
    ice: {
      intent_weight: {
        commercial: 1.0,
        transactional: 1.2,
        informational: 0.7,
        navigational: 0.4,
      },
    },
  }),
  domain_blacklist: z.array(z.string()).default([]),
  integrity_rules: integrityRulesSchema.default({
    causation_r_threshold: 0.6,
    no_fabrication: true,
    confidence_labels: [...CONFIDENCE_LABELS],
  }),
});

export type VisibilityConfig = z.infer<typeof configSchema>;
export type Brand = z.infer<typeof brandSchema>;
export type Competitor = z.infer<typeof competitorSchema>;
export type Question = z.infer<typeof questionSchema>;
export type AIEngine = z.infer<typeof aiEngineSchema>;
export type Keyword = z.infer<typeof keywordSchema>;
export type Mindword = z.infer<typeof mindwordSchema>;

/**
 * US1.3 — 配置完整性校验.
 * Returns structured errors so the wizard can highlight blocked fields in place.
 */
export interface ValidationIssue {
  path: string;
  message: string;
  severity: "error" | "warning";
}

export function validateConfig(input: unknown): {
  ok: boolean;
  config?: VisibilityConfig;
  issues: ValidationIssue[];
} {
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
        severity: "error" as const,
      })),
    };
  }

  const cfg = parsed.data;
  const issues: ValidationIssue[] = [];

  // Warnings: things that parse but degrade analysis quality.
  if (cfg.competitors.length < 3) {
    issues.push({
      path: "competitors",
      message: "建议 3–5 个竞品, 当前不足 3 个, M3 对比维度会偏薄",
      severity: "warning",
    });
  }
  if (cfg.question_set.length < 11) {
    issues.push({
      path: "question_set",
      message: "快诊建议 ≥11 问, 当前偏少, M1 分母过小会放大抽样噪音",
      severity: "warning",
    });
  }
  if (cfg.keyword_set.length === 0) {
    issues.push({
      path: "keyword_set",
      message: "关键词集为空, M12 (SEO/ICE) 将标记为未采集",
      severity: "warning",
    });
  }

  // Referential integrity: question.mindword_class must resolve to a taxonomy entry.
  const mindwordNames = new Set(cfg.mindword_taxonomy.map((m) => m.name));
  for (const [idx, q] of cfg.question_set.entries()) {
    if (q.mindword_class && !mindwordNames.has(q.mindword_class)) {
      issues.push({
        path: `question_set.${idx}.mindword_class`,
        message: `"${q.mindword_class}" 不在 mindword_taxonomy 中, M2 聚合会漏掉该问`,
        severity: "error",
      });
    }
  }

  const hasError = issues.some((i) => i.severity === "error");
  return { ok: !hasError, config: hasError ? undefined : cfg, issues };
}
