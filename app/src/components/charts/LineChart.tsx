'use client';

import {
  CartesianGrid,
  Legend,
  Line,
  LineChart as RLineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AXIS_TICK,
  CHART_DEFAULTS,
  COLORS,
  GRID_PROPS,
  lineSeriesColor,
} from '@/lib/tokens';
import { ChartFrame, type DataTableToggle } from './ChartFrame';

export interface LineDatum {
  label: string;
  [seriesKey: string]: string | number | null | undefined;
}

export interface LineSeries {
  key: string;
  name?: string;
  /** Own brand renders orange at 2.5px; competitors thin grey/blue at 1.5px. */
  isOwnBrand?: boolean;
  color?: string;
}

export interface LineChartProps {
  data: LineDatum[];
  series: LineSeries[];
  /** BSR-style axes: log scale, reversed so "up" means "better rank". */
  logScale?: boolean;
  reversedY?: boolean;
  yLabel?: string;
  valueFormat?: (value: number) => string;
  legend?: 'bottom' | 'none';
  small?: boolean;
  ariaLabel?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic table payload
  dataTableToggle?: DataTableToggle<any>;
}

export function LineChart({
  data,
  series,
  logScale = false,
  reversedY = false,
  yLabel,
  valueFormat,
  legend = 'bottom',
  small,
  ariaLabel,
  dataTableToggle,
}: LineChartProps) {
  let competitorIndex = 0;

  return (
    <ChartFrame
      small={small}
      ariaLabel={ariaLabel}
      dataTableToggle={dataTableToggle}
    >
      <ResponsiveContainer width="100%" height="100%">
        <RLineChart data={data} margin={{ top: 6, right: 12, bottom: 2, left: 2 }}>
          <CartesianGrid
            stroke={GRID_PROPS.stroke}
            strokeDasharray={GRID_PROPS.strokeDasharray}
            vertical={false}
          />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART_DEFAULTS.gridColor }}
          />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART_DEFAULTS.gridColor }}
            scale={logScale ? 'log' : 'auto'}
            domain={logScale ? ['auto', 'auto'] : undefined}
            reversed={reversedY}
            allowDataOverflow={logScale}
            tickFormatter={valueFormat ? (v: number) => valueFormat(v) : undefined}
            label={
              yLabel
                ? {
                    value: yLabel,
                    angle: -90,
                    position: 'insideLeft',
                    style: { ...AXIS_TICK, textAnchor: 'middle' },
                  }
                : undefined
            }
          />
          <Tooltip
            formatter={(v) =>
              valueFormat ? valueFormat(v as number) : (v as number)
            }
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
          {series.map((s) => {
            const own = Boolean(s.isOwnBrand);
            const color =
              s.color ?? lineSeriesColor(own, own ? 0 : competitorIndex++);
            return (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name ?? s.key}
                stroke={color}
                strokeWidth={own ? 2.5 : 1.5}
                dot={false}
                activeDot={{ r: 3 }}
                isAnimationActive={false}
                connectNulls
              />
            );
          })}
        </RLineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export default LineChart;
