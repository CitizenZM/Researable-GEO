'use client';

import {
  DataTable,
  EmptyState,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { seriesColor } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import {
  panelConfidence,
  panelData,
  panelQualifier,
  type M3Data,
  type M3TableRow,
} from './types';

const TABLE_COLUMNS: DataTableColumn<M3TableRow>[] = [
  {
    key: 'name',
    label: '品牌',
    render: (r) => (
      <>
        {r.name} {r.isOwn ? <Pill variant="b">本品</Pill> : null}
      </>
    ),
  },
  {
    key: 'mentionRate',
    label: '提及率',
    align: 'right',
    render: (r) => (r.mentionRate == null ? '未采集' : `${r.mentionRate}%`),
  },
  {
    key: 'avgRank',
    label: '平均位次',
    align: 'right',
    render: (r) => (r.avgRank == null ? '未采集' : r.avgRank.toFixed(1)),
  },
  {
    key: 'relativeGap',
    label: '相对差距 (ppt)',
    align: 'right',
    // Positive = competitor ahead of own brand.
    render: (r) =>
      r.isOwn ? '—' : r.relativeGap == null ? '未采集' : `${r.relativeGap > 0 ? '+' : ''}${r.relativeGap}`,
  },
];

export interface M3PanelProps {
  module: ModuleResult | undefined;
}

export function M3Panel({ module }: M3PanelProps) {
  const data = panelData<M3Data>(module);

  return (
    <PanelSection
      moduleId="M3"
      anchorId="m3"
      title="竞品可见度对比"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="同一问题集、同一分母下重算每个竞品的可见度 — 否则对比不成立。"
    >
      {!module || module.notCollected || !data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'M3 未产出数据，竞品对比不可计算'}
        />
      ) : (
        <>
          <div className="row2">
            <div>
              <h4>品牌 AI 提及率横向对比</h4>
              <ColoredBarChart
                data={data.chart.map((c, i) => ({
                  label: c.label,
                  value: c.value,
                  color: seriesColor(Boolean(c.isOwn), i),
                }))}
                series={[{ key: 'value', name: '提及率' }]}
                orientation="vertical"
                valueFormat="percent"
                valueMax={100}
                ariaLabel="本品与竞品的 AI 提及率对比，本品为品牌橙色"
                dataTableToggle={{
                  columns: [
                    { key: 'label', label: '品牌' },
                    { key: 'value', label: '提及率 %', align: 'right' },
                  ],
                  rows: data.chart,
                }}
              />
            </div>
            <div>
              <h4>竞品对位表</h4>
              <DataTable
                columns={TABLE_COLUMNS}
                rows={data.table}
                rowKey={(r) => r.name}
                defaultSort={{ key: 'mentionRate', dir: 'desc' }}
              />
            </div>
          </div>
          <Note>
            口径差异：本品的提及率来自直接标注；竞品的提及率由答案内品牌排序反推，两者不完全同源。
            共 {data.totalAnswers} 条有效回答。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M3Panel;
