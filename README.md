# Visibility·OS — 品牌可见度 × 竞品情报系统

输入「一个主品牌 + 一个品类 + 一组竞品」（一份 `config.json`），系统跑通「采集 → 清洗 → 分析 → 诊断 → 处方 → 报告」，产出该品牌在 **AI 答案 / 搜索 / 电商 / 社区** 中的可见度全景与可执行处方。

**核心不变式**：换品牌/品类 = 只改 L1 `config`，L2–L5 算法零改动。

---

## 快速开始

```bash
cd app
pnpm install
pnpm dev          # http://localhost:3000 — 直接渲染样例 Run
pnpm vitest run   # 测试
pnpm build        # 生产构建
```

无需任何 API key 即可查看完整 Dashboard（样例数据）。真实采集需要 `ANTHROPIC_API_KEY`，见 `.env.example`。

---

## 与原始文档集的架构偏差（重要）

`docs/system_docs/` 中的设计文件指定 **FastAPI + Celery + Redis + Playwright** 的有状态容器栈。本实现改为 **Vercel-native Next.js 全栈**，因为部署目标是 Vercel（无常驻 worker、无容器、函数有超时上限）。

| 文档规格 | 本实现 | 理由 |
|---------|--------|------|
| FastAPI (Python) | Next.js Route Handlers (TS) | Vercel 原生；单语言 monorepo |
| Celery + Redis | 单次函数内顺序编排 (`executeRun`) | serverless 无常驻 worker |
| Playwright 采集 | LLM-driven 采集器 (`AIEngineCollector`) | serverless 无浏览器运行时 |
| PostgreSQL (必需) | Drizzle schema 已建，运行时可选 | 样例 Run 走内存，便于零配置演示 |

**未受影响的部分**：L1 config 契约、指标公式、五层管线语义、诚信校验规则、模块引擎抽象 —— 这些都按文档实现。若日后要恢复重型采集，`BaseCollector` 接口不变，新增实现即可（NFR-3）。

---

## 已实现 / 未实现

**已实现**
- L1 配置层：`config.schema.json` 的 Zod 移植 + 完整性校验
- L2 采集层：`BaseCollector` / `CollectorRegistry` / 礼貌节流 / 重试退避
- L4 分析层：**M1** (GEO 可见度)、**M2** (心智词分层)、**M3** (竞品对比)
- 综合层：**X1** (三条收敛诊断)、**X2** (处方生成 + 跨模块合并 + CSV 导出)
- 诚信校验器：6 个强制落点（NFR-2）
- L5 呈现：Dashboard + 21 个 UI 组件 + 4 个图表封装
- API：`POST /api/runs`、`GET /api/runs/sample`、`GET /api/lineage`、`POST /api/configs/validate`

**未实现**（`M14 能力全景` 面板中标记为 🔒）
- M4–M13（信源结构、PR 归因、达人社区、电商 VOC、SEO/ICE、社区视频等）
- L3 四层清洗管道（M9 依赖）
- PDF / PPTX 导出（目前仅 HTML + CSV）
- 周期调度与跨 Run 趋势

X1 诊断在数据缺失时会**显式声明哪些模块未采集**，而不是把不完整的判断当成完整结论。

---

## 诚信规则（系统级硬约束，非口号）

`IntegrityValidator` 在 L4→L5 之间强制执行，违反则阻断或降级：

1. 每条 metric/finding 必须带 `confidence_label` + `source_refs`，否则拒绝入库
2. `dims` 不一致的指标禁止跨口径求和
3. `|r| < 0.6` 时自动把「导致/带动」改写为「与…同步/相关」
4. 语料性质不一致的比较强制加 disclaimer
5. 缺失值标注 `未采集`，**永不填默认值**
6. 渲染时缺少可信度标签 → 报错

样例数据全部标注 `sample`：数字是**真实计算**出来的，只是输入是合成回答。

---

## 目录结构

```
app/src/
├─ lib/
│  ├─ config/     # L1 Zod schema + 校验 + 样例配置
│  ├─ db/         # Drizzle schema (9 张表)
│  ├─ collectors/ # L2 采集器接口 + AI 引擎实现
│  ├─ llm/        # LLMClient 抽象 (Claude provider)
│  ├─ modules/    # L4 指标公式 + M1/M2/M3 + X1/X2
│  ├─ integrity/  # 诚信校验器
│  └─ orchestrator/ # Run 编排 + 样例 Run
├─ components/    # UI 组件库 + 图表封装 + 模块面板
└─ app/           # 路由 + API

docs/system_docs/ # 原始设计文档集（8 份 MD + schema + 样例 HTML）
```

---

## 测试

```bash
pnpm vitest run
```

覆盖指标公式的边界条件（空数据返回 `null` 而非 0、分母排除失败采集、未采集 ≠ 未提及）、
覆盖 vs 排位四种诊断分支、跨口径求和拦截、因果措辞改写、处方合并与排序。
