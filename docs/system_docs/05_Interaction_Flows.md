# 05 · 系统交互流程文件

## 1. 顶层用户旅程（Happy Path）

```
登录 → [配置库] 新建/选择 config
     → 配置向导(6步) → 校验通过 → 保存
     → 发起 Run(选模式+时间窗) → 运行监控页(实时进度)
     → Run 完成通知 → 报告总览页(主矛盾+KPI+X1诊断)
     → 逐模块下钻(下钻数字→来源) → 处方清单(排序/标记/导出)
     → (可选) 设为周期监控 → 情报周报/趋势
```

## 2. 关键流程详解

### 2.1 配置向导（ConfigWizard，6 步）
```
Step1 品牌     : name, official_domains[], brand_tech_terms[], product_skus[]
Step2 竞品     : competitors[]{name,domains,skus,tier}  (3–5个)
Step3 品类&市场: category, market, currency, price_bands, spec_axes, 品类特例(权威源/必含渠道)
Step4 心智词表 : mindword_taxonomy[]{name,intent_type,funnel_layer,seed_queries}  (可从模板生成)
Step5 问题&关键词: question_set[](漏斗层+同台竞品) + keyword_set[](意图+对应卖点)
Step6 渠道&引擎&权重: channels, ai_engines(+采集器选择), weights, domain_blacklist
   → [校验] 缺字段/问题集为空/竞品<1 → 阻断并高亮
   → [保存] 生成 config(version+1)
```
- 交互：每步可「用模板填充」（按品类预置）+「AI 辅助生成问题集」（基于品牌+品类调 LLM 出草案，人工改）。
- 校验实时（字段级）+ 提交级（完整性）。

### 2.2 发起 Run
```
[发起 Run] 弹窗: 选 config版本 + mode(one_shot|recurring) + time_window(默认近90天)
        + 采集器覆盖(可临时切付费/免费)
   → POST /runs → 返回 run_id → 跳运行监控页
```

### 2.3 运行监控（RunProgress）
```
状态条: pending→collecting→cleaning→analyzing→synthesizing→rendering→done
模块网格: 每模块显示 [采集%|清洗|分析] 状态灯(绿=done 黄=running 红=failed 灰=pending)
失败模块: [重试] / [跳过]  → 不阻塞其他
全部done: 通知(站内+可选邮件/推送) → [查看报告]
partial: 顶部提示「N 个模块未采集，报告将标注」
```

### 2.4 报告阅读与下钻
```
总览页: 主矛盾横幅(覆盖vs排位) + 核心KPI + X1三诊断卡 + 模块状态
  → 点任一模块卡/左导航 → 模块面板
模块面板: 图表 + 表格 + 可信度徽章
  → 点任一数字 → SourceRefPopover(展开 source_refs → 原始链接/引用/清洗理由)
  → 图表可切「查看数据表」(可达性)
```

### 2.5 处方管理
```
处方清单: 默认按 priority 降序; 列[动作|目标surface|来源模块|优先级|双引擎|证据|状态]
  → 点表头排序; 筛选(双引擎/来源模块/状态)
  → 每行状态下拉: todo→in_progress→done→dropped (PATCH /prescriptions/{id})
  → [导出 CSV] / 报告 [导出 PDF|PPTX]
```

### 2.6 周期监控与趋势
```
config → [设为周期] cron(周/双周) → schedule 生效
每次自动 Run → 趋势视图: GEO分/提及率/竞品声量 折线(跨Run)
  → 情报周报: 环比变化 + 新高引用域名告警 + 竞品新品/降价信号(占位)
告警: 满足规则(出现率↓>10ppt / 新域名进AI Top10且主品缺席) → 站内+推送
```

## 3. 状态机

### 3.1 Run 状态机
```
pending ─▶ collecting ─▶ cleaning ─▶ analyzing ─▶ synthesizing ─▶ rendering ─▶ done
   │            │            │            │              │
   └────────────┴────────────┴──── any fatal ───────────┴──▶ failed
   任一阶段部分失败(可续) ───────────────────────────────────▶ partial ─▶ (重试) ─▶ 继续
```
### 3.2 Prescription 状态机
`todo → in_progress → done`（可 `→ dropped`；可回退）。
### 3.3 Module 执行态
`pending → collecting → cleaning → analyzing → done | failed(未采集占位)`。

## 4. 时序图（关键交互）

### 4.1 发起并完成一次 Run
```
User → Web: 点"发起Run"
Web → API: POST /runs {config_id, mode, window}
API → Orchestrator: enqueue Run DAG
API → Web: 202 {run_id}
Web → API: 轮询/SSE GET /runs/{id} (progress)
Orchestrator → Collectors: 并发 collect.* → raw_record(+快照)
Orchestrator → Pipeline: clean → M9 → 各模块 analyze → metric/finding
Orchestrator → Synthesis: X1 诊断 → X2 处方
Orchestrator → Reporter: 装配 L5
Orchestrator → API: run.status=done
Web → API: GET /runs/{id}/overview → 渲染
```

### 4.2 下钻回溯
```
User → Web: 点某数字(metric)
Web → API: GET /metrics/{id}/lineage
API → DB: metric.source_refs → raw_record(payload/urls) + clean_log
API → Web: 来源列表 → SourceRefPopover 展示原始链接/引用/剔除理由
```

## 5. 空/错/边界交互

- 训练知识型引擎无法实测 → 面板显示 `estimated` 徽章 + 「近似，非实测」小注。
- 时间序列过短(M6/M8) → 面板显示快照 + 「需第2轮起积累真序列」。
- 采集器凭证缺失 → 发起 Run 前校验，提示去「设置→采集器」补齐或切免费采集器。
- 竞品清洗留存率异常低 → M9 面板高亮提示「口径已清洗，竞品原始声量含大量噪音」。

## 6. 通知与协作（P2）
Run 完成/失败、告警触发 → 站内通知中心 + 可选邮件/推送。处方可 @ 指派与备注（为团队协作预留）。
