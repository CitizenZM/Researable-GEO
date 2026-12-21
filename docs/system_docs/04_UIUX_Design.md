# 04 · 系统 UI/UX 设计文件

> 视觉基线：随附样例 `visibility_dashboard.html`（即本设计的参考实现）。本文把它规范成可复用设计系统 + 组件库 + 各模块 UI 规格。

## 1. 设计原则

1. **结论先行**：每个面板遵循「结论标题 → 副标题(条件/口径) → 图表/表格(证据)」三段式，禁止只堆数据。
2. **可信透明**：每面板右上角强制显示可信度徽章（real/measured/sample/estimated）。
3. **一屏一判断**：每模块聚焦一个核心判断 + 其标志性可视化，不堆砌。
4. **可下钻可回溯**：任一数字可点开来源。
5. **信息密度高但克制**：分析工具属性，用卡片/表格/条形，少装饰；最小化粗体与色块滥用。

## 2. 设计 Tokens

```
/* 颜色 */
--ink:#1a1e27  --sub:#616a79  --line:#e6e9f0  --bg:#f3f5f9  --card:#fff
--brand:#e8792b (主品牌高亮，橙)   --blue:#2f5fd0 (主强调)
--green:#1f8a5b (承接/正/达成)     --amber:#c07a00 (局部/估算/警示)
--red:#c8102e (零/负/告警)         --purple:#6b46c1 (社区/语义)
--grey:#aab3c2 (竞品/中性)
/* 状态语义 */
承接/全中=green · 局部/部分命中=amber · 零/全军覆没=red · 中性=grey
/* 字号 */ h1 29 · h2 19 · body 14 · table 12.5 · label 11
/* 圆角 */ card 14 · pill 12-20 · chart 10
/* 阴影 */ card: 0 1px 3px rgba(20,30,60,.06)
/* 间距 */ 8 的倍数网格
/* 字体 */ -apple-system, Segoe UI, PingFang SC, Microsoft YaHei
```

暗色模式（可选 P2）：反相 ink/bg，图表色保持不变（遵循 dataviz 一致性）。

## 3. 组件库（shadcn/ui + 自定义）

| 组件 | 用途 | 关键 props/状态 |
|------|------|----------------|
| `TopBar` | 品牌切换/品类/时间窗/模式/样例徽章 | brandSelector, filters, sampleBadge |
| `SideNav` | 分组导航(概览/AI心智/投放归因/语义电商/搜索社区/综合层)，滚动高亮 | groups[], activeId(IntersectionObserver) |
| `PanelSection` | 模块容器：mid徽章+标题+可信度徽章+副标题 | moduleId, title, confidence, subtitle |
| `KpiCard` | 单指标卡 | label, value, sub, accentColor, trend? |
| `KpiRow` | KPI卡栅格 | cards[] |
| `ConfidenceBadge` | real/measured/sample/estimated | level |
| `DataTable` | 通用表(可排序/可回溯行) | columns, rows, sortable, onCellDrill |
| `BarChart`/`LineChart`/`DoughnutChart`/`StackedBar` | Recharts 封装 | data, colorMap, axis opts |
| `MatrixHeatmap` | 逐问矩阵(问题×引擎, full/part/none) | rows, cols, cellState |
| `FunnelBars` | 清洗漏斗/漏斗分层 | stages[] |
| `DiagnosisCard` | X1诊断(warn/ok/info) | tone, title, body |
| `PrescriptionTable` | 可排序+状态标记+筛选 | rows, onSort, onStatusChange |
| `SourceRefPopover` | 点数字展开来源链接 | metricId → source_refs |
| `RunProgress` | 各模块采集/分析进度 | progress{module:{stage,pct}} |
| `ConfigWizard` | 多步配置表单 | steps[], validation |
| `EmptyState`/`ErrorState`/`Skeleton` | 未采集/失败/加载 | reason, retry |
| `ExportMenu` | 导出 HTML/PDF/PPTX | formats |
| `TrendSparkline` | 跨Run趋势(recurring) | series |

**组件↔模块映射**：每个分析模块的 `display_hints`（来自 `ModuleResult`）声明用哪些组件与字段映射，L5 据此渲染，做到「模块自描述 UI」。

## 4. 布局系统

- **三区布局**：顶栏（sticky, 深色 #0f1729）+ 左导航（216px, sticky）+ 主区（卡片流）。
- 主区每模块 = 一张 `PanelSection` 卡片，内部用 `row2`(1fr 1fr) / `row3` 栅格排图表与表格。
- 图表容器固定高度（250/210px），保证渲染稳定。
- 断点：`>1000px` 三区；`≤1000px` 收起左导航为顶部抽屉，栅格降为单列。

## 5. 各模块 UI 规格（画什么、用什么组件）

| 模块 | 标志性可视化 | 组件 | 关键交互 |
|------|------------|------|---------|
| 总览 | GEO分构成条形 + 四品牌提及率 + 主矛盾横幅 + 模块状态网格 | KpiRow, BarChart, DiagnosisCard, capgrid | 主矛盾一句话置顶 |
| M1 | 漏斗分层横向条形 + 分引擎表 + **逐问矩阵热力图** + Source Gap表 | FunnelBars, DataTable, MatrixHeatmap | 矩阵格 hover 看该问该引擎原文 |
| M2 | 15类状态表(四色pill) + 提及率条形 | DataTable, BarChart | 状态色即断层 |
| M3 | 竞品分组条形 + 横向对比表 + 定性对位卡 | StackedBar/BarChart, DataTable, DiagnosisCard | 主品高亮橙 |
| M4 | 信源类型环图 + 内容类型条形 | DoughnutChart, BarChart | TOP平台表下钻 |
| M5 | KPI四卡 + 每日发稿柱状(峰值红/促销窗) | KpiRow, BarChart | hover 看当日篇数 |
| M6 | 三 r 值卡 + 滞后扫描柱状(峰值高亮) + 双轴图 | KpiRow, BarChart, LineChart | 弱相关段灰显+说明 |
| M7 | 达人条形(集中度) + 社区条形 | BarChart×2 | 集中度风险框 |
| M8 | 搜索热度折线 + BSR对数倒置轴 | LineChart×2 | 闭环判定卡 |
| M9 | 四层清洗漏斗 + 脏数据样本表 | FunnelBars, DataTable | 每条剔除理由可看 |
| M10 | 情感堆叠条 + 形容词对位表 | StackedBar, DataTable | 语料性质disclaimer |
| M11 | 星级堆叠条 + Battlecard表 | StackedBar, DataTable | 产品卡回源链接 |
| M12 | ICE优先级条形 + SERP明细表 | BarChart, DataTable | 落地页蓝图卡展开 |
| M13 | 社区条形 + 本周可切入清单表 | BarChart, DataTable | 隐藏受众社区高亮 |
| X1 | 三诊断卡 + 收敛点框 | DiagnosisCard×3 | 主矛盾与总览联动 |
| X2 | 可排序处方表 | PrescriptionTable | 点表头排序、改状态、导出 |
| X5 | 数据流架构图(Mermaid) | 静态图 | — |
| M14 | 能力网格(已交付/可解锁) | capgrid | 解锁态说明 |

## 6. 状态设计（每个数据面板四态）

- **Loading**：`Skeleton`（卡片骨架 + 图表占位）。
- **Success**：正常渲染 + 可信度徽章。
- **Empty/未采集**：`EmptyState`，写明「该源未采集/需第2轮」，非空白。
- **Error/失败**：`ErrorState` + 重试按钮 + 失败原因；不影响其他面板。

## 7. 可信度与诚信的视觉表达

- 徽章色：real=green · measured=blue · sample=amber · estimated=amber(带虚线边)。
- 弱相关(|r|<0.6)：曲线灰显 + 「相关·非因果」小注。
- 估算值：数字后加 `~` 前缀与 `estimated` 徽章。
- 语料不同类比：面板底部固定 disclaimer 条。

## 8. 可达性（WCAG 2.1 AA，P1）

- 状态不只靠颜色：承接/局部/零 同时用 pill 文案（承接/局部/零）。
- 对比度 ≥ 4.5:1；图表加数据标签，不依赖 hover。
- 键盘可达导航与表格排序；焦点可见。
- 图表提供「查看数据表」切换（screen reader 友好）。

## 9. 导出视觉一致性

导出 HTML/PDF/PPTX 复用同一组件与 tokens：PDF 走 Playwright 打印样式（去交互、展开全部）；PPTX 每模块一页，标题+核心图+一句结论+可信度标签。
