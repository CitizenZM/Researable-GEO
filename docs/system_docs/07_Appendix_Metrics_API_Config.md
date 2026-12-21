# 07 · 附录：指标数据字典 / API 端点 / 配置 Schema

## 1. 指标数据字典（算法真源，L4 实现照此）

| 指标 key | 公式 | 口径 / 取值域 | 模块 |
|----------|------|--------------|------|
| `ai_mention_rate` | 被明确提及的回答数 / 有效回答数 | [0,1] | M1/M3 |
| `avg_rank` | mean(被提及且可排序回答的位次) | ≥1，越小越靠前 | M1/M3 |
| `top3_when_mentioned` | 被提及且前3的回答数 / 被提及回答数 | [0,1] | M1 |
| `top3_coverage` | 进前3的回答数 / 有效回答数 | [0,1] | M1 |
| `official_cite_rate` | 引用官方域名的回答数 / 有效回答数 | 多URL只记一次 | M1/M3 |
| `sentiment_dist` | count(pos\|neu\|neg)/被提及回答数 | 仅对出现主品的回答 | M1/M10 |
| `relative_mention_gap` | 竞品ai_mention_rate − 主品 | ppt，正=竞品领先 | M3 |
| `funnel_layer_appearance` | 该层被提及回答数 / 该层有效回答数 | 分层不合并 | M1 |
| `sov` | 主品被提及次数 / 赛道全品牌被提及总次数 | [0,1] 限定赛道 | M1 |
| `geo_score` | appearance(≤40)+rank(≤25)+sov(≤20)+official(≤15) | [0,100] 权重可配 | M1 |
| `geo.appearance_score` | 40 × 购问出现率 | | M1 |
| `geo.rank_score` | 25 × (1 − (avg_rank−1)/(maxRank−1)) | | M1 |
| `geo.sov_score` | 20 × sov | | M1 |
| `geo.official_score` | 15 × official_cite_rate | | M1 |
| `lag_corr` | Pearson(发稿量7日滚动, shift(下游,lag)), lag0..14→argmax | [-1,1]，因果阈0.6 | M6 |
| `retention_rate` | 有效编辑内容数 / 唯一文章数 | 四层漏斗后 | M9 |
| `kol_concentration` | Top1播放 / 全部达人播放和 | 高=爆款+陪跑 | M7 |
| `sentiment_struct` | count(pos\|neu\|neg)/语料总数 | 标语料性质 | M10 |
| `domain_occupancy` | 某域名出现在 N词前M名 的次数 | | M12 |
| `ice` | √月搜量 × 卖点相关度 × 意图权重 × 可攻性 | 越高越先打 | M12 |
| `attackability` | f(竞争度, 精选摘要/PAA空位) | [0,1] | M12 |
| `source_gap_score` | 域名被AI/SERP引用次数 × (主品缺席?1:0) | 高=优先内容处方 | M1/X1 |
| `lost_demand` | Σ 主品未上榜品类词的月搜量 | 覆盖缺口货币化 | M12 |
| `bsr_delta` | (旧BSR − 新BSR)/旧BSR | 正=改善 | M8 |
| `star_dist` | 各星级评论占比 | 按机型 | M11 |

**默认权重**（`config.weights`，可覆盖）：geo_score = 40/25/20/15；ice.intent_weight = {commercial:1.0, transactional:1.2, informational:0.7, navigational:0.4}。

**枚举**：
- `funnel_layer`: category_discovery | pain_point | attribute | comparison | brand_direct | purchase
- `intent_type`: brand_tech | experience | task | price | audience | generic
- `mindword_state`: 承接(100%) | 局部(50-99%) | 部分(1-49%) | 零(0%)
- `matrix_cell`: full | part | none
- `confidence_label`: real | measured | sample | estimated
- `source_type`(信源): 垂直媒体 | 社交社区 | 品牌基建 | 顶级媒体 | 垂直评测
- `content_type`: 榜单推荐 | 产品介绍 | 产品评测 | 竞品对比 | 使用指导 | 服务政策

## 2. LLM 任务模板（packages/core/llm_prompts，对应实现）

| 任务 | 输入 | 输出 | 用于 |
|------|------|------|------|
| `classify_relevance` | 文章文本 + subject(品类/品牌) | 相关\|不相关 + 理由 | L3 语义清洗层 |
| `answer_annotate` | AI回答文本 + 主品名 | {mentioned,rank,official_cited,sentiment,brands_ranked,cited_domains} JSON | M1 |
| `sentiment` | 文本 + target | pos\|neu\|neg | M1/M10 |
| `cluster_voc` | N条评论 | 5-8主题{name,count,quote} 好评/差评 | M11 |
| `extract_adjectives` | 语料 | [{adj_en,adj_zh,count,quote}] | M10 |
| `battlecard` | 竞品差评主题 + 主品真实被夸点 | [{竞品,差评根因,反打话术,证据}] 话术须基于真实VOC | M11 |
| `roleize_usp` | sku卖点 + 竞品 + 场景 | 角色化选择理由句[] | 处方 |

> 所有 LLM 判定写入 `metric.source_refs`，可审计。

## 3. API 端点清单（FastAPI）

```
# 配置
POST   /configs                     创建配置
GET    /configs                     列表
GET    /configs/{id}                详情
PUT    /configs/{id}                更新(version+1)
POST   /configs/{id}/validate       校验完整性
GET    /configs/{id}/trends         跨Run趋势(recurring)

# 运行
POST   /runs                        {config_id,mode,time_window,collector_overrides} 触发
GET    /runs                        运行历史
GET    /runs/{id}                   状态+progress (支持 SSE /runs/{id}/events)
POST   /runs/{id}/retry             重试失败模块
GET    /runs/{id}/overview          总览聚合 + X1 诊断
GET    /runs/{id}/modules/{mid}     单模块 metrics+findings+display_hints
GET    /metrics/{id}/lineage        回溯 source_refs → raw_record

# 处方
GET    /runs/{id}/prescriptions     列表(?sort=&filter=)
PATCH  /prescriptions/{id}          改 status
GET    /runs/{id}/prescriptions.csv 导出

# 报告
POST   /runs/{id}/reports           {format: html|pdf|pptx} 生成
GET    /reports/{id}                下载

# 采集器/调度/凭证
GET    /collectors                  健康+成本档
POST   /credentials                 加密存凭证
GET    /schedules  POST /schedules  PATCH /schedules/{id}

# 通知
GET    /notifications
```

## 4. 配置 Schema 引用

完整字段级 JSON Schema 见随附 **`config.schema.json`**（本文档集根目录）。要点回顾：
- 顶层必填：`brand, competitors, category, mindword_taxonomy, question_set, ai_engines, keyword_set, channels`。
- 品类特例通过 `category.category_special_rules`（authority_sources / must_include_channels）表达。
- 采集器选择通过 `ai_engines[].collector`（api\|browser\|web_search_approx）与 `collectors` 注册表联动。
- 诚信参数在 `integrity_rules`（causation_r_threshold=0.6、confidence_labels、no_fabrication）。

## 5. 种子数据（infra/seed）

随附样例 config（可由 `config.schema.json` 生成一份 demo）+ 样例 Dashboard(`visibility_dashboard.html`) 作为 L5 视觉验收基线。Claude Code 首个里程碑(M0/M1)应能对该 demo config 跑出 M1 全指标并在 Dashboard 骨架渲染。

## 6. 目录随附文件

```
system_docs/
├─ 00_README.md
├─ 01_PRD.md
├─ 02_System_Design.md
├─ 03_Data_Workflow.md
├─ 04_UIUX_Design.md
├─ 05_Interaction_Flows.md
├─ 06_Pages_and_Hierarchy.md
├─ 07_Appendix_Metrics_API_Config.md   ← 本文件
├─ config.schema.json                    ← L1 契约基线
└─ visibility_dashboard.html             ← L5 视觉基线(样例数据)
```
