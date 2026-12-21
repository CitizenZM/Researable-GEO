/**
 * Design tokens — warm-neutral canvas + terracotta accent.
 *
 * Derived from the Searchable reference set. Two values are read directly from
 * the product's own white-label color picker rather than eyedropped:
 * canvas #FAFAF9 and accent #C15F3C. Everything else is a Tailwind `stone`
 * ramp — every neutral carries a warm cast, which is what separates this from
 * the default blue-on-slate SaaS look.
 *
 * Mirrors src/app/globals.css :root. Use these where CSS custom properties
 * are unavailable (Recharts, inline SVG).
 */

export const COLORS = {
  /*
   * Legacy aliases from the previous blue-slate theme, remapped onto the warm
   * ramp. The 17 shipped panels import these names directly; remapping rather
   * than renaming means a missed reference can never resurrect an old value.
   */
  bg: '#faf9f7',
  card: '#ffffff',
  line: '#e7e5e4',
  brand: '#c15f3c',
  brandSoft: '#e8bfae',
  grey: '#d6d3d1',
  slate: '#57534e',
  slateMid: '#78716c',
  purple: '#a855f7',
  redDeep: '#b91c1c',
  redSoft: '#fecaca',
  greenSoft: '#bbf7d0',
  blueSoft: '#93c5fd',
  blueLine: '#3b82f6',
  cellPart: '#fde68a',
  cellPartFg: '#78350f',
  cellNone: '#fecaca',
  cellNoneFg: '#7f1d1d',
  thBg: '#f5f4f2',
  rowHover: '#faf9f7',
  cardSoft: '#faf9f7',
  midBg: '#f5f4f2',
  navHover: '#f0efed',
  off: '#d6d3d1',
  topbar: '#292524',

  // ---- core surfaces ----
  canvas: '#faf9f7',
  surface: '#ffffff',
  surfaceSubtle: '#f5f4f2',
  surfaceActive: '#f0efed',
  border: '#e7e5e4',
  borderStrong: '#d6d3d1',

  // ---- text ----
  ink: '#1c1917',
  sub: '#57534e',
  muted: '#a8a29e',

  // ---- accent ----
  /** Rationed: growth/setup CTAs, active filters, own-brand data marks. */
  accent: '#c15f3c',
  accentSoft: '#e8bfae',
  accentTint: '#fbf0eb',
  /** Second primary tier for system/data actions (Export, Generate). */
  dark: '#292524',

  // ---- semantic ----
  green: '#16a34a',
  greenBg: '#dcfce7',
  red: '#dc2626',
  redBg: '#fee2e2',
  amber: '#d97706',
  amberBg: '#fef3c7',
  blue: '#3b82f6',
  blueBg: '#dbeafe',

  // ---- heatmap ramp (position distribution / matrix cells) ----
  heatHigh: '#86efac',
  heatHighSoft: '#bbf7d0',
  heatMid: '#fde68a',
  heatMidSoft: '#fcd34d',
  heatLow: '#fecaca',
  heatLowSoft: '#fca5a5',

  // ---- chart neutrals ----
  /** Line charts default to near-black with a faint area fade. */
  chartLine: '#1c1917',
  chartArea: 'rgba(28,25,23,0.06)',
  grid: '#ecebe9',
  track: '#eeedeb',
  neutralBar: '#d6d3d1',
  neutralBarSoft: '#e7e5e4',
} as const;

export type ColorToken = keyof typeof COLORS;

/** Elevation is reserved for true overlays — cards use borders, never shadow. */
export const SHADOW = {
  overlay: '0 10px 32px rgba(28,25,23,.12), 0 2px 8px rgba(28,25,23,.06)',
  raised: '0 1px 2px rgba(28,25,23,.06)',
} as const;

export const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
/** Serif is rationed: page H1s and in-card section headings only. Never on data. */
export const FONT_SERIF =
  'ui-serif, Georgia, "Times New Roman", "Songti SC", "SimSun", serif';
export const FONT_MONO = '"SF Mono", ui-monospace, Menlo, Consolas, monospace';

export const CHART_DEFAULTS = {
  fontFamily: FONT_SANS,
  fontSize: 11,
  color: COLORS.muted,
  gridColor: COLORS.grid,
  legendBoxWidth: 10,
} as const;

export const AXIS_TICK = {
  fill: COLORS.muted,
  fontSize: 11,
  fontFamily: FONT_SANS,
} as const;

/** Horizontal gridlines only, no vertical, no axis domain stroke. */
export const GRID_PROPS = {
  stroke: COLORS.grid,
  strokeDasharray: '3 3',
  vertical: false,
} as const;

/**
 * Confidence styling.
 *
 * Per the reference's quiet-provenance pattern these render as a muted (i)
 * affordance rather than loud badges — but the label is never dropped: it
 * moves into the tooltip/adjacent caption, it does not disappear.
 */
export type ConfidenceLevel = 'real' | 'measured' | 'sample' | 'estimated';

export const CONFIDENCE_STYLES: Record<
  ConfidenceLevel,
  { bg: string; fg: string; border?: string; label: string }
> = {
  real: { bg: COLORS.greenBg, fg: '#166534', label: '真实' },
  measured: { bg: COLORS.blueBg, fg: '#1e40af', label: '实测' },
  sample: { bg: COLORS.amberBg, fg: '#854d0e', label: '样例' },
  estimated: {
    bg: COLORS.surfaceSubtle,
    fg: COLORS.sub,
    border: COLORS.borderStrong,
    label: '近似',
  },
};

export const CONFIDENCE_CLASS: Record<ConfidenceLevel, string> = {
  real: 'b-real',
  measured: 'b-measured',
  sample: 'b-sample',
  estimated: 'b-estimated',
};

/** M1 question-matrix cells. */
export const MATRIX_COLORS = {
  full: { bg: COLORS.heatHigh, fg: '#14532d' },
  part: { bg: COLORS.heatMid, fg: '#78350f' },
  none: { bg: COLORS.heatLow, fg: '#7f1d1d' },
} as const;

export type MatrixState = keyof typeof MATRIX_COLORS;

/** M2 four-state mindword coverage. */
export const MINDWORD_STATE_COLORS = {
  承接: COLORS.green,
  局部: COLORS.heatMidSoft,
  部分: COLORS.neutralBar,
  零: COLORS.heatLow,
} as const;

export type MindwordState = keyof typeof MINDWORD_STATE_COLORS;

/**
 * Own brand is ALWAYS terracotta; competitors are neutral.
 * Bar charts encode only own-vs-competitor — each bar is already labelled, so
 * varying competitor hues would imply a ranking that does not exist.
 */
export const BRAND_COLOR = COLORS.accent;
export const COMPETITOR_COLOR = COLORS.neutralBar;
export const COMPETITOR_LINE_COLOR = '#78716c';

/** Line charts DO need distinct hues — overlapping lines can't be told apart by position. */
export const COMPETITOR_SERIES = [
  '#78716c',
  '#3b82f6',
  '#2e8b8b',
  '#a855f7',
] as const;

export function seriesColor(isOwnBrand: boolean, _index = 0): string {
  return isOwnBrand ? BRAND_COLOR : COMPETITOR_COLOR;
}

export function lineSeriesColor(isOwnBrand: boolean, index = 0): string {
  return isOwnBrand
    ? BRAND_COLOR
    : COMPETITOR_SERIES[index % COMPETITOR_SERIES.length];
}

/** Categorical palette for topic/source-type breakdowns. */
export const CATEGORICAL = [
  '#c15f3c',
  '#3b82f6',
  '#16a34a',
  '#a855f7',
  '#d97706',
  '#2e8b8b',
  '#be123c',
  '#78716c',
] as const;
