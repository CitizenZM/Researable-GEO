/**
 * Design tokens — mirrors src/app/globals.css :root, which is ported
 * verbatim from docs/system_docs/visibility_dashboard.html (normative baseline).
 * Use these for Recharts / inline SVG where CSS custom properties are unavailable.
 */

export const COLORS = {
  ink: '#1a1e27',
  sub: '#616a79',
  line: '#e6e9f0',
  bg: '#f3f5f9',
  card: '#ffffff',
  brand: '#e8792b',
  blue: '#2f5fd0',
  green: '#1f8a5b',
  amber: '#c07a00',
  red: '#c8102e',
  purple: '#6b46c1',
  grey: '#aab3c2',

  // extended palette used across the dashboard body
  topbar: '#0f1729',
  topbar2: '#1c2740',
  topbarLine: '#2b3a5c',
  topbarChipFg: '#b8c4dc',
  muted: '#9aa3b2',
  midBg: '#eef2f8',
  thBg: '#fafbfd',
  rowHover: '#fafcff',
  cardSoft: '#fbfcfe',
  navHover: '#e9edf5',
  sampleBg: '#3a2a12',
  sampleFg: '#f0b866',
  sampleLine: '#5c451c',
  flowFg: '#d6e2ff',
  cellPart: '#f0b866',
  cellPartFg: '#3a2a12',
  cellNone: '#f3c0c9',
  cellNoneFg: '#7a1220',
  off: '#cfd6e0',

  // chart-only tints lifted from the sample's Chart.js datasets
  track: '#e6eaf2',
  neutralBar: '#c9d2df',
  neutralBarSoft: '#cbd3df',
  neutralBarDark: '#bcc6d6',
  slate: '#5b6472',
  slateMid: '#7a8395',
  brandSoft: '#f2b98a',
  blueSoft: '#8aa8e8',
  blueLine: '#4a90d9',
  greenSoft: '#7ec89f',
  redDeep: '#b91c1c',
  redSoft: '#f0a3a3',
} as const;

export type ColorToken = keyof typeof COLORS;

export const SHADOW =
  '0 1px 3px rgba(20,30,60,.06), 0 1px 2px rgba(20,30,60,.04)';

export const FONT_MONO = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

export const CHART_DEFAULTS = {
  fontFamily: "-apple-system,'Segoe UI','Microsoft YaHei',sans-serif",
  fontSize: 11,
  color: '#616a79',
  gridColor: '#eef2f8',
  legendBoxWidth: 10,
} as const;

/** Recharts-ready convenience objects. */
export const AXIS_TICK = {
  fill: CHART_DEFAULTS.color,
  fontSize: CHART_DEFAULTS.fontSize,
  fontFamily: CHART_DEFAULTS.fontFamily,
} as const;

export const GRID_PROPS = {
  stroke: CHART_DEFAULTS.gridColor,
  strokeDasharray: '0',
  vertical: false,
} as const;

export type ConfidenceLevel = 'real' | 'measured' | 'sample' | 'estimated';

export const CONFIDENCE_STYLES: Record<
  ConfidenceLevel,
  { bg: string; fg: string; border?: string }
> = {
  real: { bg: '#e7f4ee', fg: COLORS.green },
  measured: { bg: '#e9f0fc', fg: COLORS.blue },
  sample: { bg: '#fbf1de', fg: COLORS.amber },
  // 4th level: dashed border signals inference, not observation (doc 04 §7)
  estimated: {
    bg: '#fbf1de',
    fg: COLORS.amber,
    border: `1px dashed ${COLORS.amber}`,
  },
};

export const CONFIDENCE_CLASS: Record<ConfidenceLevel, string> = {
  real: 'b-real',
  measured: 'b-measured',
  sample: 'b-sample',
  estimated: 'b-estimated',
};

/** M1 逐问战场矩阵 cell states. */
export const MATRIX_COLORS = {
  full: { bg: COLORS.green, fg: '#ffffff' },
  part: { bg: COLORS.cellPart, fg: COLORS.cellPartFg },
  none: { bg: COLORS.cellNone, fg: COLORS.cellNoneFg },
} as const;

export type MatrixState = keyof typeof MATRIX_COLORS;

/** M2 心智词覆盖分层 state colors. */
export const MINDWORD_STATE_COLORS = {
  承接: COLORS.green, // 承接 — fully covered
  局部: COLORS.cellPart, // 局部 — partial
  部分: COLORS.neutralBar, // 部分 — thin
  零: COLORS.cellNone, // 零提及 — absent
} as const;

export type MindwordState = keyof typeof MINDWORD_STATE_COLORS;

/** Own brand is ALWAYS orange; competitors are grey (or blue when a line needs separation). */
export const BRAND_COLOR = COLORS.brand;
export const COMPETITOR_COLOR = COLORS.grey;
export const COMPETITOR_LINE_COLOR = COLORS.blueLine;

/** Ordered competitor series palette (never orange — that is reserved for own brand). */
export const COMPETITOR_SERIES = [
  COLORS.grey,
  COLORS.blueLine,
  COLORS.slate,
  COLORS.purple,
] as const;

/**
 * Categorical bar color: encodes ONLY "is this the audited brand".
 *
 * In a bar chart each bar is already labeled, so varying competitor hues adds
 * no information and actively misleads — a reader infers the colors mean
 * something. Own brand orange, every competitor the same grey.
 */
export function seriesColor(isOwnBrand: boolean, _index = 0): string {
  return isOwnBrand ? BRAND_COLOR : COMPETITOR_COLOR;
}

/**
 * Line/multi-series color: competitors DO need distinct hues here, because
 * overlapping lines cannot be told apart by position alone.
 */
export function lineSeriesColor(isOwnBrand: boolean, index = 0): string {
  return isOwnBrand
    ? BRAND_COLOR
    : COMPETITOR_SERIES[index % COMPETITOR_SERIES.length];
}
