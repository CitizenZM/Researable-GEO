'use client';

import { BarChart, type BarChartProps, type BarDatum } from '@/components/charts/BarChart';
import { COLORS } from '@/lib/tokens';

/**
 * Per-bar coloring across the RSC boundary.
 *
 * `BarChart.colorFor` is a function, and functions cannot be serialized from a
 * server component to a client one. Server panels therefore pass a plain
 * `color` string on each datum and this client wrapper turns it back into the
 * `colorFor` callback Recharts needs.
 */
export interface ColoredBarDatum extends BarDatum {
  color?: string;
}

export interface ColoredBarChartProps
  extends Omit<BarChartProps, 'data' | 'colorFor'> {
  data: ColoredBarDatum[];
}

export function ColoredBarChart({ data, ...rest }: ColoredBarChartProps) {
  return (
    <BarChart
      {...rest}
      data={data}
      colorFor={(_, i) => data[i]?.color ?? COLORS.neutralBar}
    />
  );
}

export default ColoredBarChart;
