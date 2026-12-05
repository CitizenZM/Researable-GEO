# 02 · 系统设计文件（System Design）

## 1. 架构总览

分层单体 + 异步 worker 架构（首版单租户），按「关注点」拆包，config 驱动。

```
                    ┌──────────────┐
   Browser  ◀──────▶│  apps/web     │  Next.js 14 (App Router, TS, Tailwind, shadcn/ui)
                    │  Dashboard    │  TanStack Query · Recharts/Chart.js
                    └──────┬───────┘
                           │ REST/JSON
                    ┌──────▼───────┐
                    │  apps/api     │  FastAPI (Python 3.11)  ← 读 metrics/findings，触发 Run
                    └──────┬───────┘
             enqueue jobs  │  read/write
                    ┌──────▼───────┐        ┌──────────────┐
                    │ JobOrchestr.  │───────▶│ Redis (queue) │
                    │ (Celery)      │◀───────└──────────────┘
                    └──────┬───────┘
        ┌──────────────────┼───────────────────────────┐
        ▼                  ▼                            ▼
 services/collectors  services/pipeline           packages/core
 (L2 采集器注册表)     (L3清洗 + L4 14模块)         (共享类型/schema/指标公式)
        │                  │                            
        ▼                  ▼                            
 ┌────────────────────────────────────┐      ┌──────────────┐
 │ PostgreSQL (结构化: config/run/     │      │ Object Store  │
 │  metrics/findings/prescriptions)    │      │ (raw payloads │
 └────────────────────────────────────┘      │  + 导出报告)  │
                                              └──────────────┘
 横切: LLMClient(Claude/DeepSeek) · IntegrityValidator · Logger/Tracing
```

## 2. 技术栈（推荐，Claude Code 按此实现）

| 层 | 选型 | 理由 |
|----|------|------|
| 前端 | Next.js 14 (App Router) + TypeScript + Tailwind + shadcn/ui + TanStack Query + Recharts | 生态成熟、SSR、组件可控；Recharts 与样例 Chart.js 等价 |
| 后端 API | FastAPI (Python 3.11) + Pydantic v2 | 与采集/分析同语言，类型即 schema |
| 采集/分析 | Python（httpx, Playwright, pandas, numpy, scipy, pytrends, praw） | 数据处理 + 浏览器采集 + 统计 |
| 任务编排 | Celery + Redis（DAG 由 orchestrator 组织） | 异步、可重试、可并发 |
| 数据库 | PostgreSQL 15 + SQLAlchemy 2 + Alembic | 结构化 metrics/关系；JSONB 存半结构化 |
| 对象存储 | S3 兼容（MinIO 本地 / S3 生产） | 原始 payload、生成报告 |
| LLM | 抽象 `LLMClient`：Anthropic Claude（主）/ DeepSeek（备） | 清洗/情感/聚类/角色化 |
| 导出 | Playwright→PDF；python-pptx→PPTX；服务端渲染 HTML | 复用 Dashboard 组件出报告 |
| 部署 | Docker Compose（web/api/worker/redis/postgres/minio）；生产可上 K8s | 一键起全栈 |
| 包管理 | pnpm(前端 monorepo) + uv/poetry(python) + Turborepo | 统一 monorepo |

## 3. 仓库结构（Monorepo）

```
visibility-os/
├─ apps/
│  ├─ web/                     # Next.js Dashboard (L5)
│  │  ├─ app/                  # 路由(见 06)
│  │  ├─ components/           # 组件库(见 04)
│  │  ├─ lib/api.ts            # API client
│  │  └─ types/                # 由 core 生成的 TS 类型
│  └─ api/                     # FastAPI
│     ├─ routers/              # /configs /runs /modules /prescriptions ...
│     ├─ services/             # 编排触发、报告装配
│     └─ main.py
├─ services/
│  ├─ collectors/              # L2
│  │  ├─ base.py               # BaseCollector 接口
│  │  ├─ registry.py           # CollectorRegistry
│  │  ├─ ai_engine/            # perplexity/chatgpt/gemini/deepseek/google_ai
│  │  ├─ serp/                 # dataforseo | browser_serp
│  │  ├─ ecom/                 # apify_amazon | browser_amazon | bestbuy
│  │  ├─ trends/               # pytrends
│  │  ├─ pr/                   # google_news | gdelt
│  │  └─ community/            # reddit | youtube
│  ├─ pipeline/                # L3 + L4
│  │  ├─ clean/                # 四层清洗
│  │  ├─ modules/              # m1..m13 每模块一个 Module 类
│  │  ├─ engine.py            # ModuleEngine 执行器
│  │  └─ synthesis/            # x1_diagnosis, x2_prescriptions
│  └─ orchestrator/            # JobOrchestrator + Celery tasks + DAG
├─ packages/
│  └─ core/                    # 共享: config schema, metric formulas, enums, types
├─ infra/                      # docker-compose, migrations(Alembic), seed
└─ docs/                       # 本文档集
```

## 4. 领域模型 & 数据库 Schema（PostgreSQL）

> 主键统一用 `uuid`。半结构化用 `JSONB`。所有分析结果表带 `confidence_label` 与 `source_ref`。

### 4.1 核心表

```sql
-- 配置（L1，品牌无关；完整字段见 config.schema.json / 附录）
CREATE TABLE config (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL,
  market text NOT NULL,
  payload jsonb NOT NULL,          -- 完整 config.json（brand/competitors/mindwords/questions/keywords/channels/weights...）
  version int NOT NULL DEFAULT 1,
  created_at timestamptz DEFAULT now()
);

-- 一次运行
CREATE TABLE run (
  id uuid PRIMARY KEY,
  config_id uuid REFERENCES config(id),
  mode text NOT NULL,              -- one_shot | recurring
  status text NOT NULL,            -- pending|collecting|cleaning|analyzing|synthesizing|rendering|done|failed|partial
  time_window daterange,           -- 采集时间窗
  started_at timestamptz, finished_at timestamptz,
  progress jsonb,                  -- {module_id: {stage, pct, status}}
  created_at timestamptz DEFAULT now()
);

-- 采集原始记录（L2 快照，可回溯/可复现）
CREATE TABLE raw_record (
  id uuid PRIMARY KEY,
  run_id uuid REFERENCES run(id),
  collector text NOT NULL,         -- ai_engine.perplexity | serp.browser | ...
  source_type text,                -- ai_answer|serp|review|trend|pr|reddit|youtube
  key text,                        -- 问题ID/关键词/ASIN 等
  payload jsonb NOT NULL,          -- 原始返回(带引用/链接)
  object_ref text,                 -- 大 payload 存对象存储的键
  fetched_at timestamptz NOT NULL,
  confidence_label text NOT NULL   -- real|measured|sample|estimated
);

-- 清洗漏斗日志（L3，M9诚信护城河）
CREATE TABLE clean_log (
  id uuid PRIMARY KEY, run_id uuid, brand_scope text,
  stage text,                      -- unique|keyword_match|domain_blacklist|semantic_llm|dedup
  in_count int, out_count int, removed int,
  reason_samples jsonb,            -- 逐条处置理由样本(可追溯)
  created_at timestamptz DEFAULT now()
);

-- 指标（L4，每个数字一行，可回溯）
CREATE TABLE metric (
  id uuid PRIMARY KEY,
  run_id uuid REFERENCES run(id),
  module_id text NOT NULL,         -- m1..m13, x1
  key text NOT NULL,               -- ai_mention_rate | geo_score | ice.<kw> ...
  dims jsonb,                      -- 维度: {brand, engine, funnel_layer, mindword...}
  value numeric,
  value_json jsonb,                -- 复杂值(矩阵/分布/序列)
  confidence_label text NOT NULL,
  source_refs jsonb,               -- 指向 raw_record.id[] / URL[]
  created_at timestamptz DEFAULT now()
);

-- 发现/洞察（L4→L5 结构化结论）
CREATE TABLE finding (
  id uuid PRIMARY KEY, run_id uuid, module_id text,
  title text, statement text, evidence jsonb,
  confidence_label text, severity text,   -- info|warn|critical
  created_at timestamptz DEFAULT now()
);

-- 处方（X2）
CREATE TABLE prescription (
  id uuid PRIMARY KEY, run_id uuid,
  action text, target_surface text, source_module text,
  priority numeric,                -- = source_gap分 或 ICE
  dual_engine boolean, evidence text,
  status text DEFAULT 'todo',      -- todo|in_progress|done|dropped
  created_at timestamptz DEFAULT now()
);

-- 导出报告
CREATE TABLE report (
  id uuid PRIMARY KEY, run_id uuid,
  format text,                     -- html|pdf|pptx
  object_ref text, created_at timestamptz DEFAULT now()
);

-- 采集器凭证(加密)
CREATE TABLE credential (
  id uuid PRIMARY KEY, collector text, secret_enc bytea, meta jsonb
);

-- 调度(recurring)
CREATE TABLE schedule (
  id uuid PRIMARY KEY, config_id uuid, cron text, enabled boolean,
  last_run_id uuid, next_run_at timestamptz
);
```

### 4.2 关键索引
`metric(run_id, module_id, key)`；`raw_record(run_id, collector)`；`prescription(run_id, status, priority DESC)`。

### 4.3 跨 Run 趋势
趋势视图从 `metric` 按 `config_id → run.created_at` 聚合（如 `geo_score` 时间序列），支撑 recurring 周报与告警。

## 5. 模块引擎（ModuleEngine，L4 核心抽象）

每个分析模块实现统一接口，使「新增维度 = 注册一个 Module」（NFR-3）。

```python
# services/pipeline/modules/base.py
class Module(Protocol):
    id: str                      # "m1"
    name: str
    requires: list[str]          # 依赖的 collector/source_type 或前置模块
    def analyze(self, ctx: RunContext) -> ModuleResult: ...

@dataclass
class ModuleResult:
    metrics: list[Metric]
    findings: list[Finding]
    display_hints: dict          # 给 L5 的图表类型/字段映射(见 04)
    suggestions: list[Suggestion]
```

- `RunContext` 提供：`config`、对 `raw_record`/`clean corpus` 的访问、`LLMClient`、`IntegrityValidator`。
- `ModuleEngine` 按依赖拓扑排序执行模块，写 `metric/finding`，把 `suggestions` 汇给 X2。
- 每个模块的 `input/calculation/output/display/suggestion` 详细规格见 `03_Data_Workflow §4`。

## 6. 采集器接口（CollectorRegistry，L2 可插拔）

```python
# services/collectors/base.py
class BaseCollector(Protocol):
    name: str                    # "ai_engine.perplexity"
    source_type: str             # "ai_answer"
    cost_tier: str               # "paid" | "free"
    def collect(self, task: CollectTask) -> list[RawRecord]: ...
    def health(self) -> HealthStatus: ...

# 同一 source_type 下付费/免费实现可互换，由 config.ai_engines[].collector 选择
CollectorRegistry.register(PerplexityBrowserCollector())   # free
CollectorRegistry.register(OpenRouterAICollector())        # paid
```

**首版必做采集器（免费栈，P0）**：`ai_engine.browser`（各引擎）、`serp.browser`（Google 前10 + PAA）、`trends.pytrends`、`ecom.browser_amazon`、`community.reddit`、`pr.gdelt`。
**付费替代（同接口，P1）**：`serp.dataforseo`、`ecom.apify_amazon`、`ai_engine.openrouter`。

**采集礼貌**：免费浏览器采集内置随机间隔、并发上限、失败退避（NFR-7）。

## 7. LLM 抽象（LLMClient，横切）

把报告里的「语义清洗/情感/聚类/形容词/角色化」黑盒标准化为可复用 LLM 任务：

```python
class LLMClient(Protocol):
    def classify_relevance(self, text, subject) -> RelevanceVerdict   # L3 语义层
    def sentiment(self, text, target) -> Literal["pos","neu","neg"]   # M10/M1
    def cluster_topics(self, docs, k_range) -> list[Topic]            # M11 VOC
    def extract_adjectives(self, docs) -> list[AdjHit]                # M10
    def roleize_usp(self, sku, competitors, scenes) -> list[str]      # 角色化处方
```

- 提供者：`ClaudeProvider`（默认）、`DeepSeekProvider`（成本备选）。
- 所有 LLM 任务模板固化在 `packages/core/llm_prompts/`（对应前面 P1–P5 prompt 库）。
- LLM 判定结果入 `metric.source_refs`，可审计。

## 8. 诚信校验器（IntegrityValidator，NFR-2 硬约束）

在 L4→L5 之间强制运行，违反则阻断或降级措辞：
- 缺失值 → 标 `estimated/未采集`，禁止用默认值当证据。
- 不同解析/去重粒度的 metric 禁止跨口径求和（校验 `dims` 一致性）。
- 相关性 finding：`|r|<config.integrity_rules.causation_r_threshold(0.6)` → 自动把「导致/带动」改写为「与…同步/相关」。
- 语料性质（自投PR vs 自然媒体）不一致时，比较类 finding 强制加 disclaimer。
- 每条 metric/finding 必须带 `confidence_label + source_refs`，否则不入库。

## 9. API 设计（REST，详端点见附录 07 §3）

- `POST /configs`、`GET /configs/{id}`、`POST /configs/{id}/validate`
- `POST /runs`（{config_id, mode, time_window}）→ 触发编排；`GET /runs/{id}`（含 progress）
- `GET /runs/{id}/modules/{module_id}`（metrics+findings+display_hints）
- `GET /runs/{id}/overview`（总览聚合 + X1 诊断）
- `GET /runs/{id}/prescriptions`（排序/筛选）；`PATCH /prescriptions/{id}`（改 status）
- `POST /runs/{id}/reports`（{format}）→ 生成导出；`GET /reports/{id}`
- `GET /configs/{id}/trends`（跨 Run 趋势，recurring）
- `GET /collectors`（健康与凭证状态）；`POST /schedules`

## 10. 部署与运行

`docker-compose up` 起：`web(3000) · api(8000) · worker · redis · postgres · minio`。`.env` 配 LLM key 与采集器凭证。`alembic upgrade head` 建表，`seed` 载样例 config。生产替换 minio→S3、加反向代理与鉴权。
