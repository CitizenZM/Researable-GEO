'use client';

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { CHART_DEFAULTS, COLORS } from '@/lib/tokens';
import { ChartFrame, type DataTableToggle } from './ChartFrame';

export interface DoughnutSlice {
  label: string;
  value: number;
  color?: string;
}

/** Chart.js `cutout:'58%'` → Recharts innerRadius as a percentage string. */
const INNER_RADIUS = '58%';

const FALLBACK_COLORS = [
  COLORS.brand,
  COLORS.blue,
  COLORS.green,
  COLORS.amber,
  COLORS.purple,
  COLORS.grey,
  COLORS.slateMid,
  COLORS.red,
];

export interface DoughnutChartProps {
  data: DoughnutSlice[];
  legend?: 'right' | 'bottom' | 'none';
  valueFormat?: (value: number) => string;
  small?: boolean;
  ariaLabel?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generic table payload
  dataTableToggle?: DataTableToggle<any>;
}

export function DoughnutChart({
  data,
  legend = 'right',
  valueFormat,
  small,
  ariaLabel,
  dataTableToggle,
}: DoughnutChartProps) {
  return (
    <ChartFrame
      small={small}
      ariaLabel={ariaLabel}
      dataTableToggle={dataTableToggle}
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius={INNER_RADIUS}
            outerRadius="82%"
            paddingAngle={1}
            stroke="#fff"
            strokeWidth={1}
            isAnimationActive={false}
          >
            {data.map((s, i) => (
              <Cell
                key={s.label}
                fill={s.color ?? FALLBACK_COLORS[i % FALLBACK_COLORS.length]}
              />
            ))}
          </Pie>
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
          {legend !== 'none' ? (
            <Legend
              layout={legend === 'right' ? 'vertical' : 'horizontal'}
              align={legend === 'right' ? 'right' : 'center'}
              verticalAlign={legend === 'right' ? 'middle' : 'bottom'}
              iconSize={CHART_DEFAULTS.legendBoxWidth}
              wrapperStyle={{
                fontSize: CHART_DEFAULTS.fontSize,
                color: CHART_DEFAULTS.color,
              }}
            />
          ) : null}
        </PieChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export default DoughnutChart;
