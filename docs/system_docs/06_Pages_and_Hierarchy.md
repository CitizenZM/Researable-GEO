# 06 · 页面功能与层级总结

## 1. 信息架构（IA）总树

```
Visibility·OS
├─ 认证
│  └─ /login                       登录
├─ 工作台
│  └─ /                            首页/工作台(最近Run、快捷入口、告警)
├─ 配置
│  ├─ /configs                     配置库(列表)
│  ├─ /configs/new                 配置向导(6步)
│  └─ /configs/[id]                配置详情/编辑/版本
├─ 运行
│  ├─ /runs                        运行历史(列表, 状态/模式/时间)
│  ├─ /runs/new                    发起Run(选config+模式+窗口)
│  └─ /runs/[id]                   运行监控(实时进度)
├─ 报告(核心, 一次Run一份)
│  └─ /runs/[id]/report            报告外壳(左导航18面板)
│     ├─ #overview                 总览
│     ├─ #m1 … #m13                14分析模块面板
│     ├─ #x1                       诊断引擎
│     ├─ #x2                       处方清单
│     ├─ #x5                       架构&数据流
│     └─ #m14                      能力全景
├─ 处方(可跨Run聚合视图)
│  └─ /runs/[id]/prescriptions     处方清单(独立全屏, 与#x2同源)
├─ 趋势(recurring)
│  └─ /configs/[id]/trends         跨Run趋势 + 情报周报
├─ 设置
│  ├─ /settings/collectors         采集器与凭证/健康
│  ├─ /settings/schedules          周期监控管理
│  └─ /settings/general            通用(通知/导出模板/暗色)
└─ 通知
   └─ /notifications               通知中心(Run完成/失败/告警)
```

## 2. 页面层级（3 层）

- **L0 应用外壳**：顶栏(全局品牌切换/搜索/通知) + 主导航(工作台/配置/运行/趋势/设置)。
- **L1 功能区页面**：配置库、运行历史、报告外壳、处方、趋势、设置。
- **L2 报告内面板**：报告外壳下的 18 个锚点面板（左导航分组切换/滚动高亮）。

## 3. 每个页面：功能 · 主要组件 · 数据源

| 页面 | 核心功能 | 主要组件 | 数据源(API) |
|------|---------|---------|------------|
| `/login` | 登录鉴权 | 表单 | auth |
| `/` 工作台 | 最近Run、快捷发起、告警摘要、模块全景入口 | KpiRow, 列表, 告警条 | /runs, /notifications |
| `/configs` | 配置库列表、复制、删除、跑一次 | DataTable, ExportMenu | GET /configs |
| `/configs/new` | 6步配置向导 + 模板 + AI辅助 + 校验 | ConfigWizard, 校验提示 | POST /configs, /validate |
| `/configs/[id]` | 查看/编辑/版本历史 | 表单, 版本列表 | GET/PUT /configs/{id} |
| `/runs` | 运行历史(状态/模式/耗时/结果) | DataTable, 状态徽章 | GET /runs |
| `/runs/new` | 发起Run(config版本+模式+窗口+采集器覆盖) | 弹窗表单 | POST /runs |
| `/runs/[id]` 监控 | 实时进度、模块状态灯、失败重试/跳过 | RunProgress, 模块网格 | GET /runs/{id}(SSE) |
| `/runs/[id]/report` 报告外壳 | 18面板容器、左导航、导出 | SideNav, PanelSection, ExportMenu | GET /runs/{id}/* |
| ├ #overview | 主矛盾横幅+KPI+X1诊断+模块状态 | DiagnosisCard, KpiRow, capgrid | /overview |
| ├ #m1 GEO | 漏斗分层/分引擎/逐问矩阵/SourceGap | MatrixHeatmap, FunnelBars, DataTable | /modules/m1 |
| ├ #m2 心智词 | 15类状态表+条形 | DataTable, BarChart | /modules/m2 |
| ├ #m3 竞品对比 | 分组条形+横向表+对位卡 | BarChart, DataTable | /modules/m3 |
| ├ #m4 信源结构 | 类型环图+内容条形+TOP平台 | DoughnutChart, DataTable | /modules/m4 |
| ├ #m5 PR结构 | KPI+每日节奏柱状 | KpiRow, BarChart | /modules/m5 |
| ├ #m6 滞后归因 | r值卡+滞后扫描+双轴 | KpiRow, BarChart, LineChart | /modules/m6 |
| ├ #m7 达人社区 | 达人条形+社区条形 | BarChart×2 | /modules/m7 |
| ├ #m8 战役 | 搜索折线+BSR倒置轴 | LineChart×2, DiagnosisCard | /modules/m8 |
| ├ #m9 清洗 | 四层漏斗+脏数据样本 | FunnelBars, DataTable | /modules/m9 |
| ├ #m10 语义 | 情感堆叠+形容词对位 | StackedBar, DataTable | /modules/m10 |
| ├ #m11 电商VOC | 星级堆叠+Battlecard+产品卡 | StackedBar, DataTable | /modules/m11 |
| ├ #m12 SEO | ICE条形+SERP表+落地页蓝图 | BarChart, DataTable | /modules/m12 |
| ├ #m13 社区视频 | 社区条形+本周清单 | BarChart, DataTable | /modules/m13 |
| ├ #x1 诊断 | 三诊断卡+收敛点 | DiagnosisCard×3 | /overview(diagnosis) |
| ├ #x2 处方 | 可排序处方表 | PrescriptionTable | /prescriptions |
| ├ #x5 架构 | 数据流Mermaid图 | 静态图 | — |
| └ #m14 能力 | 已交付/可解锁网格 | capgrid | /modules/m14 |
| `/runs/[id]/prescriptions` | 全屏处方管理(排序/筛选/状态/导出) | PrescriptionTable, ExportMenu | GET/PATCH /prescriptions |
| `/configs/[id]/trends` | 跨Run趋势+情报周报 | LineChart, TrendSparkline, 周报卡 | GET /configs/{id}/trends |
| `/settings/collectors` | 采集器健康+凭证管理+付费/免费切换 | DataTable, 凭证表单 | GET /collectors, /credentials |
| `/settings/schedules` | 周期监控增删改 | DataTable, cron编辑 | /schedules |
| `/settings/general` | 通知/导出模板/暗色/口径阈值 | 表单 | /settings |
| `/notifications` | 通知中心 | 列表 | /notifications |

## 4. 导航与信息优先级

- **一级导航（顶栏/主导航）**：工作台 · 配置 · 运行 · 趋势 · 设置。
- **报告内左导航分组**（与 04/样例一致）：概览 · AI&心智(M1-M4) · 投放&归因(M5-M8) · 语义&电商(M9-M11) · 搜索&社区(M12-M13) · 综合层(X1/X2/X5/M14)。
- **视觉优先级**：报告总览页把「主矛盾一句话 + X1 三诊断」置于首屏，其余模块次之；处方清单是行动出口，全局可一键跳转。

## 5. 权限与页面可见性（P1，为多角色预留）
- 管理员：全部页面含设置/采集器凭证。
- 分析师：配置、运行、报告、处方、趋势（不含凭证明文）。
- 只读：报告、趋势、处方（只看）。

## 6. 空/加载/错误页面态
每数据页遵循 04 §6 四态：Skeleton / Success / Empty(未采集说明) / Error(重试)。列表页无数据显示引导性 EmptyState（如「还没有配置，去新建」）。
