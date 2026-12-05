import {
  pgSchema,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  jsonb,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

/**
 * Visibility·OS owns its own Postgres schema.
 *
 * The database is shared with another project, so living in `public` would risk
 * table-name collisions (`config`, `run`, `metric` are all plausible names
 * elsewhere). A dedicated schema makes the boundary explicit and lets RLS be
 * revoked wholesale for anon/authenticated roles.
 */
export const visibilityOs = pgSchema("visibility_os");
const pgTable = visibilityOs.table;

/**
 * Data model — port of 02_System_Design §4.
 *
 * NFR-2 诚信可审计: every analysis-result row carries confidence_label + source_refs.
 * NFR-8: run_id isolates all derived data, leaving room for multi-tenant later.
 */

export const config = pgTable("config", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  market: text("market").notNull(),
  payload: jsonb("payload").notNull(), // full VisibilityConfig
  version: integer("version").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const run = pgTable(
  "run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    configId: uuid("config_id")
      .references(() => config.id, { onDelete: "cascade" })
      .notNull(),
    mode: text("mode").notNull(), // one_shot | recurring
    // pending|collecting|cleaning|analyzing|synthesizing|rendering|done|failed|partial
    status: text("status").notNull().default("pending"),
    windowStart: timestamp("window_start", { withTimezone: true }),
    windowEnd: timestamp("window_end", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    progress: jsonb("progress").$type<Record<string, ModuleProgress>>().default({}),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("run_config_idx").on(t.configId, t.createdAt)],
);

/** L2 采集快照 — NFR-1 可复现的基础 */
export const rawRecord = pgTable(
  "raw_record",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .references(() => run.id, { onDelete: "cascade" })
      .notNull(),
    collector: text("collector").notNull(), // "ai_engine.perplexity"
    sourceType: text("source_type").notNull(), // ai_answer|serp|review|trend|pr|reddit|youtube
    key: text("key"), // question id / keyword / ASIN
    payload: jsonb("payload").notNull(),
    objectRef: text("object_ref"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
    confidenceLabel: text("confidence_label").notNull(),
  },
  (t) => [index("raw_run_collector_idx").on(t.runId, t.collector)],
);

/** L3 清洗漏斗日志 — M9 诚信护城河, 逐层可追溯 */
export const cleanLog = pgTable("clean_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id")
    .references(() => run.id, { onDelete: "cascade" })
    .notNull(),
  brandScope: text("brand_scope").notNull(),
  stage: text("stage").notNull(), // unique|keyword_match|domain_blacklist|semantic_llm|dedup
  inCount: integer("in_count").notNull(),
  outCount: integer("out_count").notNull(),
  removed: integer("removed").notNull(),
  reasonSamples: jsonb("reason_samples").default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** L4 指标 — 每个数字一行, 可回溯 */
export const metric = pgTable(
  "metric",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .references(() => run.id, { onDelete: "cascade" })
      .notNull(),
    moduleId: text("module_id").notNull(), // m1..m13, x1
    key: text("key").notNull(), // ai_mention_rate | geo_score | ice.<kw>
    dims: jsonb("dims").$type<Record<string, string>>().default({}),
    value: numeric("value"),
    valueJson: jsonb("value_json"), // matrices / distributions / series
    confidenceLabel: text("confidence_label").notNull(),
    sourceRefs: jsonb("source_refs").$type<string[]>().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("metric_run_module_key_idx").on(t.runId, t.moduleId, t.key)],
);

export const finding = pgTable("finding", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id")
    .references(() => run.id, { onDelete: "cascade" })
    .notNull(),
  moduleId: text("module_id").notNull(),
  title: text("title").notNull(),
  statement: text("statement").notNull(),
  evidence: jsonb("evidence").default([]),
  confidenceLabel: text("confidence_label").notNull(),
  severity: text("severity").notNull().default("info"), // info|warn|critical
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const prescription = pgTable(
  "prescription",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .references(() => run.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(),
    targetSurface: text("target_surface"),
    sourceModule: text("source_module").notNull(),
    priority: numeric("priority").notNull().default("0"),
    dualEngine: boolean("dual_engine").notNull().default(false),
    evidence: text("evidence"),
    status: text("status").notNull().default("todo"), // todo|in_progress|done|dropped
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("presc_run_status_priority_idx").on(t.runId, t.status, t.priority)],
);

export const report = pgTable("report", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id")
    .references(() => run.id, { onDelete: "cascade" })
    .notNull(),
  format: text("format").notNull(), // html|pdf|pptx
  objectRef: text("object_ref"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const schedule = pgTable("schedule", {
  id: uuid("id").primaryKey().defaultRandom(),
  configId: uuid("config_id")
    .references(() => config.id, { onDelete: "cascade" })
    .notNull(),
  cron: text("cron").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  lastRunId: uuid("last_run_id"),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
});

export interface ModuleProgress {
  stage: "pending" | "collecting" | "cleaning" | "analyzing" | "done" | "failed";
  pct: number;
  status?: string;
  error?: string;
}

export type ConfigRow = typeof config.$inferSelect;
export type RunRow = typeof run.$inferSelect;
export type MetricRow = typeof metric.$inferSelect;
export type FindingRow = typeof finding.$inferSelect;
export type PrescriptionRow = typeof prescription.$inferSelect;
export type RawRecordRow = typeof rawRecord.$inferSelect;
export type CleanLogRow = typeof cleanLog.$inferSelect;
