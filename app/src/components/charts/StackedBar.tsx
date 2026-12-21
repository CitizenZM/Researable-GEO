'use client';

import { BarChart, type BarDatum, type BarSeries } from './BarChart';
import type { DataTableToggle } from './ChartFrame';

export interface StackedBarProps {
  data: BarDatum[];
  series: Omit<BarSeries, 'stackId' | 'radius'>[];
  /** Percent axis capped at 100 (default). Pass a number for raw totals. */
  max?: number | 'percent';
  legend?: 'bottom' | 'none';
  small?: boolean;
  ariaLabel?: string;
  categoryWidth?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic table payload
  dataTableToggle?: DataTableToggle<any>;
}

/** Horizontal 100%-stacked bar — the 情感结构 / 覆盖分层 pattern. */
export function StackedBar({
  data,
  series,
  max = 'percent',
  legend = 'bottom',
  small,
  ariaLabel,
  categoryWidth,
  dataTableToggle,
}: StackedBarProps) {
  const percent = max === 'percent';
  return (
    <BarChart
      data={data}
      orientation="horizontal"
      series={series.map((s) => ({ ...s, stackId: 'stack', radius: 3 }))}
      valueFormat={percent ? 'percent' : 'raw'}
      valueMax={percent ? 100 : max}
      legend={legend}
      small={small}
      ariaLabel={ariaLabel}
      categoryWidth={categoryWidth}
      dataTableToggle={dataTableToggle}
    />
  );
}

export default StackedBar;
