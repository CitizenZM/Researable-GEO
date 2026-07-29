import type { ModuleResult } from '@/lib/modules/base';
import type { ConfidenceLevel } from '@/lib/tokens';
import type { MatrixCell } from '@/components/ui/MatrixHeatmap';
import type { DiagnosisTone } from '@/components/ui/DiagnosisCard';
import type { KpiAccent } from '@/components/ui/KpiCard';
import type { MindwordState } from '@/lib/tokens';

/**
 * Typed views over `ModuleResult.data`. The modules build these payloads
 * (see m1-geo.ts / m2-mindword.ts / m3-competitor.ts / x1-diagnosis.ts);
 * this file is the read-side of that contract so panels stay `any`-free.
 */

export interface PanelDataBase {
  confidence?: ConfidenceLevel;
  qualifier?: string;
}

export interface M1Kpi {
  label: string;
  value: string;
  sub: string;
  accent: KpiAccent;
}

export interface GeoBreakdown {
  appearanceScore: number;
  rankScore: number;
  sovScore: number;
  officialScore: number;
  total: number;
}

export interface M1FunnelStage {
  label: string;
  value: number;
  display: string;
}

export interface M1EngineRow {
  engine: string;
  mentionRate: number | null;
  avgRank: number | null;
  officialCiteRate: number | null;
}

export interface M1MatrixData {
  rowLabels: string[];
  colLabels: string[];
  cells: MatrixCell[][];
}

export interface SourceGapRow {
  domain: string;
  citations: number;
  brandAbsent: boolean;
  score: number;
}

export interface M1Data extends PanelDataBase {
  kpis: M1Kpi[];
  geoBreakdown: GeoBreakdown;
  funnelStages: M1FunnelStage[];
  perEngine: M1EngineRow[];
  matrix: M1MatrixData;
  sourceGap: SourceGapRow[];
  sentiment: { pos: number; neu: number; neg: number } | null;
  sov: number | null;
}

export interface M2StateRow {
  name: string;
  intentType: string;
  funnelLayer: string;
  state: MindwordState | '未采集';
  mentionRate: number | null;
  questionCount: number;
}

export interface M2ChartRow {
  label: string;
  value: number;
  state: MindwordState;
}

export interface M2Data extends PanelDataBase {
  states: M2StateRow[];
  chart: M2ChartRow[];
  summary: { total: number; full: number; zero: number };
}

export interface M3TableRow {
  name: string;
  isOwn: boolean;
  mentionRate: number | null;
  avgRank: number | null;
  relativeGap: number | null;
}

export interface M3ChartRow {
  label: string;
  value: number;
  isOwn: boolean;
}

export interface M3Data extends PanelDataBase {
  table: M3TableRow[];
  chart: M3ChartRow[];
  totalAnswers: number;
}

export interface X1Diagnosis {
  title: string;
  body: string;
  tone: DiagnosisTone;
}

export interface X1ConvergenceRow {
  domain: string;
  score: number;
}

export interface X1Data extends PanelDataBase {
  diagnoses: X1Diagnosis[];
  convergence: X1ConvergenceRow[];
  missingModules: string[];
}

/**
 * Read a module's `data` payload as the panel's contract type.
 *
 * Modules that bailed out via `notCollected()` carry an empty `data` object, so
 * callers must check `notCollected` before trusting these fields — the panels do.
 */
export function panelData<T extends PanelDataBase>(
  result: ModuleResult | undefined,
): T | undefined {
  return result?.data as T | undefined;
}

/**
 * Confidence for the section header. Falls back to `estimated` (the weakest,
 * dashed-border label) rather than silently claiming a stronger provenance.
 */
export function panelConfidence(
  result: ModuleResult | undefined,
): ConfidenceLevel {
  const c = result?.data?.confidence;
  return c === 'real' || c === 'measured' || c === 'sample' || c === 'estimated'
    ? c
    : 'estimated';
}

export function panelQualifier(result: ModuleResult | undefined): string | undefined {
  const q = result?.data?.qualifier;
  return typeof q === 'string' ? q : undefined;
}

/** Percent renderer that keeps `null` visibly missing instead of showing 0%. */
export function pct(v: number | null | undefined, digits = 0): string {
  return v == null ? '—' : `${(v * 100).toFixed(digits)}%`;
}

export function num(v: number | null | undefined, digits = 1): string {
  return v == null ? '—' : v.toFixed(digits);
}
