'use client';

import {
  Bar,
  BarChart as RBarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AXIS_TICK, CHART_DEFAULTS, COLORS, GRID_PROPS } from '@/lib/tokens';
import { ChartFrame, type DataTableToggle } from './ChartFrame';

export interface BarDatum {
  label: string;
  [seriesKey: string]: string | number | null | undefined;
}

export interface BarSeries {
  key: string;
  name?: string;
  color?: string;
  /** Recharts bar corner radius; the baseline uses 5 / 4 / 3. */
  radius?: 5 | 4 | 3;
  stackId?: string;
}

export interface BarChartProps {
  data: BarDatum[];
  series: BarSeries[];
  /** `horizontal` maps to Recharts `layout="vertical"` (bars run left→right). */
  orientation?: 'vertical' | 'horizontal';
  /** Per-bar coloring — wins over `series.color` when provided. */
  colorFor?: (entry: BarDatum, index: number) => string;
  /** `percent` appends `%` to value-axis ticks and tooltips. */
  valueFormat?: 'percent' | 'raw';
  valueMax?: number;
  legend?: 'bottom' | 'none';
  small?: boolean;
  /** Explicit pixel height; overrides the default box. */
  height?: number;
  ariaLabel?: string;
  categoryWidth?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic table payload
  dataTableToggle?: DataTableToggle<any>;
}

export function BarChart({
  data,
  series,
  orientation = 'vertical',
  colorFor,
  valueFormat = 'raw',
  valueMax,
  legend = 'none',
  small,
  height,
  ariaLabel,
  categoryWidth = 110,
  dataTableToggle,
}: BarChartProps) {
  const horizontal = orientation === 'horizontal';
  const fmt = (v: number | string) =>
    valueFormat === 'percent' ? `${v}%` : String(v);

  const valueAxisProps = {
    tick: AXIS_TICK,
    tickLine: false,
    axisLine: { stroke: CHART_DEFAULTS.gridColor },
    tickFormatter: fmt,
    domain: valueMax !== undefined ? ([0, valueMax] as [number, number]) : undefined,
  };
  const categoryAxisProps = {
    dataKey: 'label',
    tick: AXIS_TICK,
    tickLine: false,
    axisLine: { stroke: CHART_DEFAULTS.gridColor },
  };

  return (
    <ChartFrame
      small={small}
      height={height}
      ariaLabel={ariaLabel}
      dataTableToggle={dataTableToggle}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RBarChart
          data={data}
          layout={horizontal ? 'vertical' : 'horizontal'}
          margin={{ top: 6, right: 12, bottom: 2, left: 2 }}
        >
          {/* soft grid on the value axis only; never on the category axis */}
          <CartesianGrid
            stroke={GRID_PROPS.stroke}
            strokeDasharray={GRID_PROPS.strokeDasharray}
            vertical={horizontal}
            horizontal={!horizontal}
          />
          {horizontal ? (
            <>
              <XAxis type="number" {...valueAxisProps} />
              <YAxis type="category" width={categoryWidth} {...categoryAxisProps} />
            </>
          ) : (
            <>
              <XAxis type="category" {...categoryAxisProps} />
              <YAxis type="number" {...valueAxisProps} />
            </>
          )}
          <Tooltip
            cursor={{ fill: 'rgba(238,242,248,.6)' }}
            formatter={(v) => fmt(v as number)}
            contentStyle={{
              fontSize: CHART_DEFAULTS.fontSize,
              fontFamily: CHART_DEFAULTS.fontFamily,
              borderRadius: 8,
              border: `1px solid ${COLORS.line}`,
            }}
          />
          {legend === 'bottom' ? (
            <Legend
              verticalAlign="bottom"
              iconSize={CHART_DEFAULTS.legendBoxWidth}
              wrapperStyle={{
                fontSize: CHART_DEFAULTS.fontSize,
                color: CHART_DEFAULTS.color,
              }}
            />
          ) : null}
          {series.map((s) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name ?? s.key}
              stackId={s.stackId}
              fill={s.color ?? COLORS.neutralBar}
              radius={s.radius ?? 5}
              isAnimationActive={false}
            >
              {colorFor
                ? data.map((entry, i) => (
                    <Cell key={`${s.key}-${i}`} fill={colorFor(entry, i)} />
                  ))
                : null}
            </Bar>
          ))}
        </RBarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export default BarChart;
