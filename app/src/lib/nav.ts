/**
 * Information architecture.
 *
 * The 17 analysis panels used to live on one long scroll with anchor nav. That
 * works for a report but not for an app: there is no way to deep-link a view,
 * filters have no scope, and the page weight grows with every module.
 *
 * Here each analytical concern becomes a route with its own tab bar, following
 * the reference product's shape (sidebar → page → tabs → filter row → cards).
 * Panels are re-homed by *question answered*, not by module number, so a user
 * looking for "how do we compare to competitors" finds one page rather than
 * three scattered sections.
 */

export interface NavItem {
  href: string;
  label: string;
  /** Sidebar count badge, e.g. open prescriptions. */
  badge?: string | number;
  beta?: boolean;
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    label: '概览',
    items: [{ href: '/', label: '总览' }],
  },
  {
    label: '可见度',
    items: [
      { href: '/visibility', label: 'AI 可见度' },
      { href: '/competitors', label: '竞品对位' },
      { href: '/sources', label: '信源与社区' },
    ],
  },
  {
    label: '搜索与内容',
    items: [
      { href: '/seo', label: 'SEO 关键词' },
      { href: '/semantic', label: '语义与电商' },
    ],
  },
  {
    label: '投放归因',
    items: [{ href: '/attribution', label: 'PR 与战役' }],
  },
  {
    label: '行动',
    items: [
      { href: '/prescriptions', label: '处方清单' },
      { href: '/trends', label: '趋势监控' },
    ],
  },
  {
    label: '配置',
    items: [
      { href: '/configs', label: '配置库' },
      { href: '/capabilities', label: '能力全景' },
    ],
  },
];

/** Tabs within a page. `panel` names the component the tab renders. */
export interface PageTab {
  id: string;
  label: string;
  /** Module ids whose panels this tab shows, in order. */
  modules: string[];
}

export interface PageSpec {
  href: string;
  /** Serif H1. */
  title: string;
  subtitle: string;
  tabs: PageTab[];
}

export const PAGES: Record<string, PageSpec> = {
  '/visibility': {
    href: '/visibility',
    title: 'AI 可见度',
    subtitle: '品牌在各 AI 引擎答案中的出现、排位与心智覆盖。',
    tabs: [
      { id: 'overview', label: '可见度', modules: ['m1'] },
      { id: 'mindwords', label: '心智词覆盖', modules: ['m2'] },
    ],
  },
  '/competitors': {
    href: '/competitors',
    title: '竞品对位',
    subtitle: '同一问题集、同一分母下的横向可见度对比，以及清洗后的同口径声量。',
    tabs: [
      { id: 'compare', label: '可见度对比', modules: ['m3'] },
      { id: 'cleaning', label: '数据清洗', modules: ['m9'] },
    ],
  },
  '/sources': {
    href: '/sources',
    title: '信源与社区',
    subtitle: 'AI 在本品类信任哪些证据来源，以及哪些社区/视频 surface 值得切入。',
    tabs: [
      { id: 'structure', label: '信源结构', modules: ['m4'] },
      { id: 'community', label: '社区与视频', modules: ['m13'] },
      { id: 'kol', label: '达人与社区腿', modules: ['m7'] },
    ],
  },
  '/seo': {
    href: '/seo',
    title: 'SEO 关键词战场',
    subtitle: '搜索侧的品类需求在哪里丢失，以及按 ICE 排序先打哪个词。',
    tabs: [{ id: 'keywords', label: '关键词与 ICE', modules: ['m12'] }],
  },
  '/semantic': {
    href: '/semantic',
    title: '语义与电商',
    subtitle: '市场用哪些词谈论每个主体，以及 listing 侧的星级与 VOC 结构。',
    tabs: [
      { id: 'semantic', label: '语义战场', modules: ['m10'] },
      { id: 'ecommerce', label: '电商实测 + VOC', modules: ['m11'] },
    ],
  },
  '/attribution': {
    href: '/attribution',
    title: 'PR 与战役',
    subtitle: '投放结构、发稿到下游的滞后相关，以及热度与榜位是否形成闭环。',
    tabs: [
      { id: 'pr', label: 'PR 投放结构', modules: ['m5'] },
      { id: 'lag', label: '滞后相关归因', modules: ['m6'] },
      { id: 'campaign', label: '竞品对打战役', modules: ['m8'] },
    ],
  },
};

/**
 * Human-readable module names, for surfaces that list modules generically
 * (coverage strips, run summaries) rather than rendering a specific panel.
 * X1/X2 are cross-module and have no owning analytics page.
 */
export const MODULE_TITLES: Record<string, string> = {
  m1: 'GEO / AI 可见度',
  m2: '心智词覆盖分层',
  m3: '竞品可见度对比',
  m4: '信源结构分析',
  m5: 'PR 投放量与结构',
  m6: '滞后相关归因',
  m7: '达人与社区腿',
  m8: '竞品对打战役',
  m9: '竞品数据清洗',
  m10: '语义战场分析',
  m11: '电商实测 + VOC',
  m12: 'SEO 关键词战场',
  m13: '社区 & 视频 surface',
  x1: '跨模块诊断引擎',
  x2: '处方生成器',
};

/** Which page owns a given module — used to build drill-down links. */
export function pageForModule(moduleId: string): { href: string; tab: string } | null {
  for (const spec of Object.values(PAGES)) {
    for (const tab of spec.tabs) {
      if (tab.modules.includes(moduleId)) return { href: spec.href, tab: tab.id };
    }
  }
  return null;
}
