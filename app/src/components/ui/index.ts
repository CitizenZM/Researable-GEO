/** Visibility·OS UI component library — presentational only, no data fetching. */

export { AppShell } from './AppShell';
export type {
  AppShellProps,
  NavGroup,
  NavSection,
  NavItem,
} from './AppShell';

export { PanelSection } from './PanelSection';
export type { PanelSectionProps } from './PanelSection';

export { ConfidenceBadge } from './ConfidenceBadge';
export type { ConfidenceBadgeProps } from './ConfidenceBadge';

export { KpiCard } from './KpiCard';
export type { KpiCardProps, KpiAccent } from './KpiCard';
export { KpiRow } from './KpiRow';
export type { KpiRowProps } from './KpiRow';

export { DataTable } from './DataTable';
export type {
  DataTableProps,
  DataTableColumn,
  DataTableSort,
  CellAlign,
} from './DataTable';

export { MatrixHeatmap } from './MatrixHeatmap';
export type { MatrixHeatmapProps, MatrixCell } from './MatrixHeatmap';

export { FunnelBars } from './FunnelBars';
export type { FunnelBarsProps, FunnelStage } from './FunnelBars';

export { DiagnosisCard } from './DiagnosisCard';
export type { DiagnosisCardProps, DiagnosisTone } from './DiagnosisCard';

export { EmptyState } from './EmptyState';
export type { EmptyStateProps } from './EmptyState';
export { ErrorState } from './ErrorState';
export type { ErrorStateProps } from './ErrorState';
export { Skeleton } from './Skeleton';
export type { SkeletonProps, SkeletonVariant } from './Skeleton';

export { Pill } from './Pill';
export type { PillProps, PillVariant } from './Pill';

export { Note } from './Note';
export type { NoteProps } from './Note';

export { SiteNav } from './SiteNav';
export type { SiteNavProps, SiteNavLink } from './SiteNav';
export { CrossPageLinks } from './CrossPageLinks';
export { CROSS_PAGE_LINKS } from './routes';
export type { CrossPageLink } from './routes';

// Charts re-exported for a single import surface.
export { ChartFrame } from '../charts/ChartFrame';
export type { ChartFrameProps, DataTableToggle } from '../charts/ChartFrame';
export { BarChart } from '../charts/BarChart';
export type { BarChartProps, BarDatum, BarSeries } from '../charts/BarChart';
export { LineChart } from '../charts/LineChart';
export type { LineChartProps, LineDatum, LineSeries } from '../charts/LineChart';
export { DoughnutChart } from '../charts/DoughnutChart';
export type { DoughnutChartProps, DoughnutSlice } from '../charts/DoughnutChart';
export { StackedBar } from '../charts/StackedBar';
export type { StackedBarProps } from '../charts/StackedBar';
