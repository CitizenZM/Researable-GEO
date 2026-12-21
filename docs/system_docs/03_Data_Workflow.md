# 03 · 数据 Workflow 设计文件

## 1. 五层管线总流程

```
L1 定义 ──▶ L2 采集 ──▶ L3 清洗 ──▶ L4 分析(14模块) ──▶ 综合层(X1→X2) ──▶ L5 呈现/导出
config     raw_record   clean corpus   metric+finding      diagnosis+prescription   dashboard+report
             +快照        +clean_log
```

一次 Run 的状态机（`run.status`）：
`pending → collecting → cleaning → analyzing → synthesizing → rendering → done`
（任一阶段部分失败 → `partial`；致命失败 → `failed`；支持从最后成功阶段续跑）。

## 2. 编排（JobOrchestrator，DAG）

Run 被拆成任务 DAG，由 Celery 执行；模块间按 `Module.requires` 拓扑排序，模块内可并发。

```
[collect.ai_engine] ┐
[collect.serp]      ├─▶ [clean(per competitor)] ─▶ [M9] ─▶ [M3][M10]
[collect.ecom]      ├─────────────────────────────────▶ [M11]
[collect.trends]    ├─▶ [M6][M8]
[collect.pr]        ┘
[collect.ai_engine] ─▶ [M1] ─▶ [M2][M4]
[collect.serp]      ─▶ [M12]
[collect.community] ─▶ [M13][M7]
   全部 metric 就绪 ─▶ [X1 诊断] ─▶ [X2 处方] ─▶ [L5 装配/导出]
```

规则：
- 采集任务并发（受采集器并发上限约束），失败重试 3 次后标 `partial`，不阻塞其他分支。
- 分析模块只在其依赖采集/前置模块成功后触发；缺依赖则该模块产出「未采集」占位 finding（诚信）。
- `X1/X2` 需全部（或声明的必需）模块 metric 就绪；缺失模块在诊断中如实标注影响面。

## 3. 数据血缘（Lineage）与可回溯

```
raw_record(id) ──used_by──▶ metric.source_refs[] ──rollup──▶ finding.evidence
                                                   └────────▶ prescription.evidence
```
UI 任一数字可点击 → 展开其 `source_refs` → 跳到 `raw_record.payload` 的原始链接/引用。清洗剔除的每条带 `clean_log.reason_samples`。

## 4. 逐模块数据流规格（Input / Calculation / Output / Display / Suggestion）

> 公式符号见 `07 附录·数据字典`。此处给每模块的工程化数据流。

### M1 · GEO / AI 可见度
- **Input**：`config.question_set × config.ai_engines`；采集器 `ai_engine.*` 产出 `raw_record{answer_text, mentioned, rank, cited_domains[], official_cited, sentiment, brands_ranked[]}`。
- **Calculation**：ai_mention_rate、avg_rank、top3_share、official_cite_rate、sentiment_dist、funnel_layer_appearance（按 `question.funnel_layer` 分组）、SoV（限定赛道）、geo_score（四项加权）、per_engine_appearance、source_gap_score（域名引用×主品缺席）、question_matrix（问题×引擎，取值 full/part/none）。
- **Output**：`metric`（上述 key）+ `finding`（覆盖vs排位判断）+ `source_gap_list`。
- **Display**：漏斗分层横向条形、分引擎表、逐问矩阵热力图、GEO四KPI、Source Gap处方表、AI原声墙。
- **Suggestion**：黄格(1–2引擎已提)→一步能抢；source_gap 高分域名→内容铺设；品类层低→扩场景词。

### M2 · 心智词覆盖分层
- **Input**：M1 明细按 `question.mindword_class` 聚合。
- **Calculation**：每类 mention_rate/official/rank/top3；state = `100%→承接 / 50-99%→局部 / 1-49%→部分 / 0%→零`；零提及类数/总类数。
- **Output**：`mindword_states[]` + 覆盖断层 finding。
- **Display**：15类状态表(四色) + 提及率条形。
- **Suggestion**：零提及且属泛需求/购买意图的类优先补。

### M3 · 竞品可见度对比
- **Input**：对 brand + 每 competitor 跑同一 M1 统计（同问题集/同分母）。
- **Calculation**：每品牌 mention_rate/official/avg_rank；relative_gap（ppt）；位置标签规则（覆盖最广/排序第一/低覆盖较高位置…）。
- **Output**：`brand_compare[]`。
- **Display**：竞品横向表(主品高亮) + 分组条形 + 定性对位卡。
- **Suggestion**：对标覆盖最广竞品学广覆盖；明确主品属二分诊断哪类。

### M4 · 信源结构分析
- **Input**：全部回答引用明细 `{url, domain, source_type, content_type, platform}`。
- **Calculation**：source_type_dist、content_type_dist、top_platforms(按聚合引用)、official_evidence_chain。
- **Output**：四组占比 + 官网承接明细。
- **Display**：信源类型环图、内容类型条形、TOP平台表、官网明细表。
- **Suggestion**：榜单推荐占比高→产角色化榜单内容；官网承接窄→扩结构化产品角色页。

### M5 · PR 投放量与结构
- **Input**：`pr.*` 采集 `{date, title, source, sku, media_tier, uvm}`。
- **Calculation**：total、tier_dist(10M+/1M+)、head_ratio、per_sku、daily_cadence。
- **Output**：`pr_summary` + `daily_cadence[]`。
- **Display**：KPI四卡 + 机型发稿表 + 每日节奏柱状(标峰值/促销窗)。
- **Suggestion**：结构反推资源优先级；峰值集中度评估周脉冲。

### M6 · 滞后相关归因
- **Input**：三条日级序列（发稿量/搜索热度(trends)/BSR改善）对齐。
- **Calculation**：`r(lag)=Pearson(发稿量7日滚动, shift(下游,lag))`, lag 0..14 → argmax；分 发稿→搜索、搜索→BSR、发稿→BSR 三对。
- **Output**：`lag_corr[]{pair, peak_lag, peak_r, curve}` + 带货窗口 finding。**诚信**：`|r|<0.6` 只描述。
- **Display**：三 r 值卡 + 滞后扫描柱状(峰值高亮) + BSR/发稿双轴图。
- **Suggestion**：按峰值滞后设投放节奏；弱相关段降级为快照。

### M7 · 达人与社区腿
- **Input**：达人记录 + 社区贴。
- **Calculation**：concentration=Top1播放/总播放；subreddit_dist；闭环识别(垂类社区↔场景)。
- **Output**：`kol_stats` + `subreddit_dist`。
- **Display**：达人条形 + 社区条形 + 集中度风险框。
- **Suggestion**：集中度过高→分散；放大闭环垂类社区。

### M8 · 竞品对打战役
- **Input**：每战役 主品SKU + 竞品SKU 的 trends + BSR + 发稿量。
- **Calculation**：search_gap_trend(倍数随时间)、bsr_delta=`(旧-新)/旧`、发稿-BSR对齐(引用M6)、闭环判定。
- **Output**：`battles[]{rivals, search_gap_trend, bsr_delta, verdict}`。
- **Display**：搜索热度折线 + BSR对数倒置轴 + 发稿柱状 双图。
- **Suggestion**：借竞品下行窗集中发稿；给下一步。

### M9 · 竞品数据清洗（前置 M3/M10）
- **Input**：竞品媒体监测全集 + `config.domain_blacklist` + 品类词组。
- **Calculation**：四层漏斗 `unique →①keyword_match →②domain_blacklist →③semantic_llm(LLMClient.classify_relevance, 批×50) →④dedup`；retention_rate。
- **Output**：`clean_corpus` + `clean_log`(逐层剔除数+样本理由) + 同口径对比结论。
- **Display**：脏数据样本表(可追溯) + 四层漏斗图 + 口径改变结论框。
- **Suggestion**：任何竞品声量对比必先跑；留存率=竞品内容质量信号。

### M10 · 语义战场
- **Input**：清洗后各品牌语料（标 `corpus_type`: pr_owned/media_natural）。
- **Calculation**：wordfreq(去停用+型号词)、sentiment_struct(%)、adjective_positioning(LLM抽取)。
- **Output**：三组 + 心智对位结论。
- **Display**：词频条形 + 情感堆叠条 + 形容词对位表 + 结论框。
- **Suggestion**：确认差异化路线；**标注语料性质不同类比**。

### M11 · 电商实测 + VOC + Battlecard
- **Input**：`ecom.*` 产品卡 `{price,rating,review_count,bsr}` + 最近N条评论(主品+竞品)。
- **Calculation**：star_dist；VOC 主题聚类(LLM, 好评/差评各5-8主题+条数+原声)；形容词；Battlecard(竞品≤3★差评根因→主品被验证优势，**话术必须基于主品真实VOC**)。
- **Output**：`product_cards` + `star_dist` + `voc` + `battlecard[]`。
- **Display**：产品卡表(回源链接) + 星级堆叠条 + 夸/怨主题表 + Battlecard表。
- **Suggestion**：正评→卖点清单；差评→改进输入；Battlecard→对位话术。

### M12 · SEO 关键词战场 + ICE
- **Input**：`config.keyword_set` + `serp.*` 每词前10域名+月搜量+PAA+主品排名+SERP特征。
- **Calculation**：上榜词数、漏走需求量=Σ未上榜词月搜、domain_occupancy、`ICE=√vol×卖点相关×意图权重×可攻性`。
- **Output**：`serp_table` + `domain_occupancy` + `ice_ranked` + `landing_blueprints` + `paa_pool`。
- **Display**：SERP表 + 域名占位条形 + ICE表 + 落地页蓝图卡 + PAA胶囊池。
- **Suggestion**：「占品牌名丢品类需求」诊断；按ICE给先打清单；每词配落地页+PAA。

### M13 · 社区 & 视频 surface
- **Input**：`community.reddit/youtube` 命中数/热帖/原声/视频密度。
- **Calculation**：community_map(按命中排序,高亮主场)、隐藏受众社区识别、视频密度、与M1 Source Gap+M12 PAA合并成 weekly_actionable。
- **Output**：`community_map` + `voice_quotes` + `video_ecosystem` + `weekly_actionable`。
- **Display**：社区条形 + 热帖表 + 原声 + 视频表 + 本周清单。
- **Suggestion**：双引擎选题；优先隐藏受众社区真实答疑。

### X1 · 诊断引擎（跨模块）
- **Input**：各模块 metric。
- **Calculation**：规则①覆盖vs排位(M1提及率×均位)；规则②SEO∩GEO(M1品类层出现率×M12品类词上榜)；规则③闭环(M6 peak_r×M8 bsr_delta)；诊断收敛点=合并 M1/M4/M12/M13 的 source gap 去重排序。
- **Output**：3条 diagnosis finding + 统一 source gap 总清单。
- **Display**：三诊断卡 + 收敛点框。

### X2 · 处方生成器
- **Input**：各模块 suggestions + X1 source gap 总清单。
- **Calculation**：归一为 `prescription` 对象；priority = source_gap分 或 ICE；去重；排序(优先 dual_engine 且 priority 高)。
- **Output**：`prescription[]`（可标 status）。
- **Display**：可排序处方表 + 导出。

## 5. 采集时序与快照（可复现，NFR-1）

- 每次 Run 采集写入 `raw_record` 并对大 payload 落对象存储，附 `fetched_at`。重跑分析用同一 Run 的快照 → 确定性。
- 需时间序列的模块（M6/M8）：首轮无历史时给「快照 + 需第2轮起积累」finding（诚信）；recurring 模式逐轮累积成真序列。
- Google Trends 为原始搜索热度来源（几乎无损）；BSR 历史首轮取快照，之后每轮采一次自建序列。

## 6. 错误处理与降级矩阵

| 情况 | 处理 |
|------|------|
| 某采集器失败(重试耗尽) | 该 source_type 相关模块产「未采集」占位 finding；run=partial；不阻塞其他 |
| 训练知识型AI引擎无法实测 | 标 `estimated/近似`，不复刻内部记忆 |
| 月搜量免费源缺失 | 用 Trends 相对指数替代，标 `estimated` |
| LLM 语义判定超时 | 降批重试；仍失败则该批标 `unclassified`，计入 clean_log 不误删 |
| 时间序列过短 | M6/M8 降级为快照 + 说明 |

## 7. 诚信规则在管线中的落点（IntegrityValidator）

1. 入库校验：每 `metric/finding` 必带 `confidence_label + source_refs`。
2. 口径校验：跨口径 metric 禁止求和（比对 `dims`）。
3. 因果校验：`|r|<0.6` 自动改写措辞。
4. 语料校验：`corpus_type` 不一致的比较强制 disclaimer。
5. 缺失校验：无数据一律标注，不填默认值。
6. 呈现校验：L5 渲染时强制显示可信度标签，缺失则报错。

## 8. 调度与周期监控（recurring）

`schedule.cron` 触发新 Run（同 config）→ 跑全管线 → 写 metric → 趋势视图对比上轮：
- 生成情报周报（GEO分/提及率/竞品声量 环比 + 新冒出的高引用域名告警 + 竞品新品/降价信号占位）。
- 告警规则示例：`本轮出现率环比↓>10ppt` 或 `新域名进入 AI 高频引用 Top10 且主品缺席` → 推送。
