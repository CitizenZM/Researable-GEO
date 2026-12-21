# Visibility·OS — 品牌可见度 × 竞品情报系统

输入「一个主品牌 + 一个品类 + 一组竞品」（一份 `config.json`），系统跑通「采集 → 清洗 → 分析 → 诊断 → 处方 → 报告」，产出该品牌在 **AI 答案 / 搜索 / 电商 / 社区** 中的可见度全景与可执行处方。

**核心不变式**：换品牌/品类 = 只改 L1 `config`，L2–L5 算法零改动。

🔗 **线上演示**：https://visibility-os-six.vercel.app （样例数据，无需登录）

![status](https://img.shields.io/badge/modules-15%2F15-16a34a)
![tests](https://img.shields.io/badge/tests-243%20passing-16a34a)
![routes](https://img.shields.io/badge/routes-13-3b82f6)

---

## 快速开始

```bash
cd app
pnpm install
pnpm dev          # http://localhost:3000 — 直接渲染样例 Run
pnpm vitest run   # 243 个测试
pnpm build        # 生产构建
```

无需任何 API key 即可查看完整 Dashboard（样例数据）。真实采集需要 `ANTHROPIC_API_KEY`；持久化需要 `DATABASE_URL`。见 `app/.env.example`。

配置目前仅作为内存中的草稿使用，不会持久化。`POST /api/runs` 只在内存中执行，不会持久化 Run。`/api/health` 会如实报告当前部署**实际具备**哪些能力：

```json
{ "capabilities": { "liveCollection": false, "persistence": false }, "moduleCount": 14 }
```

---

## 页面结构

侧边栏导航 + 路由页 + 页内 tab。每个视图都可深链，`?tab=` 保留其余查询参数。

| 路由 | Tabs | 模块 |
|------|------|------|
| `/` | — | 总览 KPI + X1 诊断 + Top 处方 + 采集覆盖 |
| `/visibility` | 可见度 · 心智词覆盖 | M1 · M2 |
| `/competitors` | 可见度对比 · 数据清洗 | M3 · M9 |
| `/sources` | 信源结构 · 社区与视频 · 达人与社区腿 | M4 · M13 · M7 |
| `/seo` | 关键词与 ICE | M12 |
| `/semantic` | 语义战场 · 电商实测+VOC | M10 · M11 |
| `/attribution` | PR 投放结构 · 滞后相关归因 · 竞品对打战役 | M5 · M6 · M8 |
| `/prescriptions` | — | X2（可排序/筛选/改状态/导出 CSV） |
| `/capabilities` | — | M14 能力全景（从运行时模块注册表推导） |
| `/trends` | — | 跨 Run 趋势 + 环比告警 |
| `/configs`, `/configs/new` | — | 配置库 + 6 步配置向导 |
| `/runs/[id]` | — | Run 状态 |

**API**：`POST /api/runs`（不持久化）· `POST /api/runs/persist`（落库）· `GET /api/runs/sample` · `GET /api/lineage` · `GET /api/trends` · `GET /api/export?format=html\|md\|csv\|pdf` · `POST /api/configs/validate` · `GET /api/health` · `GET /api/cron/recurring`

---

## 已实现 / 未实现

**已实现（15 / 15 模块）**

- **L1 配置**：`config.schema.json` 的 Zod 移植 + 完整性校验 + 6 步向导
- **L2 采集**：`BaseCollector` / `CollectorRegistry` / 礼貌节流 / 重试退避；AI 引擎、SERP 采集器
- **L3 清洗**：四层管道（唯一 URL → 品类词硬匹配 → 域名黑名单 → 语义判定 → 转载去重）+ 逐层剔除日志与可追溯理由
- **L4 分析**：M1–M13 全部十三个模块
- **综合层**：X1 三条收敛诊断（全部收敛，无「数据不足」）· X2 处方生成 + 跨模块合并
- **诚信校验器**：6 个强制落点（NFR-2）
- **持久化**：Supabase Postgres（`visibility_os` 独立 schema，RLS 默认拒绝）
- **导出**：HTML / Markdown / CSV，含可信度标签与「数据覆盖说明」
- **调度**：Vercel Cron 周期运行 + 跨 Run 趋势 + 环比告警（>10ppt）
- **L5 呈现**：13 条路由 · 17 个面板 · 21 个 UI 组件 + 图表封装

**未实现 / 已知限制**

- 真实 PDF/PPTX：serverless 无浏览器运行时。`format=pdf` 返回打印优化 HTML 并在响应头 `X-Export-Note` 声明，**不伪造 `.pdf` 后缀**
- 付费采集源（DataForSEO / Apify）：接口已就绪（NFR-3），未接实现
- SERP 与部分 VOC 为 LLM 近似或词典回退，相应指标标注 `estimated` 而非 `measured`
- 多租户：数据模型以 `run_id` 隔离，但无租户边界与鉴权

X1 诊断在数据缺失时**显式声明哪些模块未采集**，而不是把不完整的判断当成完整结论。

---

## 诚信规则（系统级硬约束，非口号）

`IntegrityValidator` 在 L4→L5 之间强制执行，违反则阻断或降级：

1. 每条 metric/finding 必须带 `confidence_label` + `source_refs`，否则**拒绝入库**
2. `dims` 不一致的指标**禁止跨口径求和**
3. `|r| < 0.6`（阈值来自 config）时自动把「导致/带动」改写为「与…同步/相关」
4. 语料性质不一致的比较**强制加 disclaimer**
5. 缺失值标注 `未采集`，**永不填默认值**
6. 渲染时缺少可信度标签 → 报错

样例数据全部标注 `sample`：数字是**真实计算**出来的，只是输入是合成语料。

---

## 架构偏差（与原始文档集）

`docs/system_docs/` 指定 **FastAPI + Celery + Redis + Playwright** 的有状态容器栈。本实现改为 **Vercel-native Next.js 全栈**，因为部署目标是 Vercel（无常驻 worker、无容器、函数有超时上限）。

| 文档规格 | 本实现 | 理由 |
|---------|--------|------|
| FastAPI (Python) | Next.js Route Handlers (TS) | Vercel 原生；单语言 monorepo |
| Celery + Redis | 单次函数内顺序编排 (`executeRun`) | serverless 无常驻 worker |
| Playwright 采集 | LLM-driven 采集器 | serverless 无浏览器运行时 |
| PostgreSQL（必需） | Drizzle + Supabase，运行时可选 | 无 DB 时降级为内存样例并**如实声明** |

**未受影响**：L1 config 契约、指标公式、五层管线语义、诚信校验规则、模块引擎抽象。恢复重型采集时 `BaseCollector` 接口不变，新增实现即可（NFR-3）。

---

## 变更记录

### 设计系统重构（最新）
UI 参照 Searchable（app.searchable.com，同赛道产品）重做。调色板中 canvas `#faf9f7` 与 accent `#c15f3c` 取自该产品自身的 white-label 取色器，非目测。

- **结构**：17 面板单页滚动 → 9 条路由 + 页内 tab，按「回答什么问题」而非模块编号分组
- **视觉**：暖石灰底 + 克制的赤陶强调色（仅 CTA 与本品数据，不进导航）、衬线仅用于页面 H1、边框代替阴影、表头句式大小写、无斑马纹
- **修复 4 个只有肉眼能发现的问题**（全部通过编译）：
  - 侧边栏硬编码显示 `Searchable`（参考产品名）→ 改为被审计品牌名
  - 页面 H1 与面板标题重复 → 新增 `bare` 模式，去标题但**保留可信度标签**
  - KPI 卡按位置分配彩色顶边，暗示不存在的严重度排序 → 统一为普通边框
  - M1 漏斗 <40% 用赤陶色，与全局「赤陶=本品」规则冲突 → 改用 heat ramp 低位色

### 模块与后端
- M5/M6/M8 时间序列模块 → **X1 规则③ 收敛**（滞后相关 r=0.83 @ lag 5，BSR +27.2%）
- M7/M10/M11 → 15/15 模块全部产出指标
- M12 SEO/ICE → **X1 规则② 收敛**（AI 17% / 搜索 0% 双侧缺席）
- L3 四层清洗 + M9（样例中本品留存 61%，竞品 42–43%）
- Postgres 持久化、报告导出、Vercel Cron、跨 Run 趋势

### 修复的实质缺陷
| 问题 | 影响 |
|------|------|
| M9 把商品评论当媒体语料清洗 → 崩溃被吞成 `notCollected` | M9 + M10 双模块静默失效，看起来像「缺数据」而非崩溃 |
| `KpiCard` 的 prop 是 `small`，模块传的是 `sub` | 32 个 KPI 的口径副标题全部丢失（`词典投票·estimated` 等） |
| X1 为「本品已在场」的域名生成处方 | 15 条处方里 8 条是「去我们已经在的地方建内容」 |
| `role="img"` 导致 Recharts 容器测量为 0×0 | 所有图表空白 |
| 竞品柱状图按索引循环配色 | 暗示不存在的排序 |
| M8 品类级搜索提升显示在每品牌行 | 读作该品牌的需求增长 |

---

## 目录结构

```
app/src/
├─ lib/
│  ├─ config/       # L1 Zod schema + 校验 + 样例配置
│  ├─ db/           # Drizzle schema + client + repository
│  ├─ collectors/   # L2 采集器接口 + AI 引擎 / SERP 实现
│  ├─ llm/          # LLMClient 抽象（Claude provider）
│  ├─ pipeline/     # L3 四层清洗
│  ├─ modules/      # L4 指标公式 + M1–M13 + X1/X2
│  ├─ integrity/    # 诚信校验器
│  ├─ export/       # 报告导出
│  ├─ orchestrator/ # Run 编排 + 样例 Run
│  ├─ nav.ts        # IA：路由 → 标题/tab/模块
│  └─ tokens.ts     # 设计 token
├─ components/      # UI 组件库 + 图表封装 + 17 个模块面板
└─ app/             # 路由 + API

docs/system_docs/   # 原始设计文档集（8 份 MD + schema + 样例 HTML）
```

---

## 测试

```bash
cd app && pnpm vitest run
```

243 个测试，覆盖：

- 指标公式边界（空数据返回 `null` 而非 0、分母排除失败采集、未采集 ≠ 未提及）
- 覆盖 vs 排位四种诊断分支
- 诚信校验 6 个落点的**对抗性**用例（跨口径求和拦截、因果措辞按配置阈值改写、缺失值不填默认）
- L3 清洗漏斗（通配符黑名单不误伤 `notslickdeals.net`、转载去重、LLM 失败保留证据、同口径保证）
- M12 ICE 公式与「占品牌名丢品类需求」诊断
- M9 输入选择回归（评论不进媒体漏斗）
- 处方合并、去重与双引擎排序
