'use client';

import {
  DataTable,
  EmptyState,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
  type PillVariant,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS, MINDWORD_STATE_COLORS, type MindwordState } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import {
  panelConfidence,
  panelData,
  panelQualifier,
  type M2Data,
  type M2StateRow,
} from './types';

/** 承接=绿 / 局部=琥珀 / 部分=中性 / 零=红 — matches MINDWORD_STATE_COLORS. */
const STATE_PILL: Record<MindwordState, PillVariant> = {
  承接: 'g',
  局部: 'a',
  部分: 'k',
  零: 'r',
};

function isMindwordState(v: string): v is MindwordState {
  return v === '承接' || v === '局部' || v === '部分' || v === '零';
}

const STATE_COLUMNS: DataTableColumn<M2StateRow>[] = [
  { key: 'name', label: '心智词' },
  { key: 'intentType', label: '意图类型' },
  { key: 'funnelLayer', label: '漏斗层' },
  { key: 'questionCount', label: '问题数', align: 'right' },
  {
    key: 'mentionRate',
    label: '提及率',
    align: 'right',
    // null means the class was never asked — show 未采集, never 0%.
    render: (r) => (r.mentionRate == null ? '未采集' : `${r.mentionRate}%`),
  },
  {
    key: 'state',
    label: '状态',
    render: (r) =>
      isMindwordState(r.state) ? (
        <Pill variant={STATE_PILL[r.state]}>{r.state}</Pill>
      ) : (
        <Pill variant="k">未采集</Pill>
      ),
  },
];

export interface M2PanelProps {
  module: ModuleResult | undefined;
}

export function M2Panel({ module }: M2PanelProps) {
  const data = panelData<M2Data>(module);

  return (
    <PanelSection
      moduleId="M2"
      anchorId="m2"
      title="心智词覆盖分层"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="按心智词聚合 M1 的逐问结果。泛需求 / 购买意图层的「零提及」是全报告里最贵的缺口。"
    >
      {!module || module.notCollected || !data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'M2 未产出数据，心智词分层不可计算'}
        />
      ) : (
        <>
          <div className="row2">
            <div>
              <h4>心智词状态表</h4>
              <DataTable
                columns={STATE_COLUMNS}
                rows={data.states}
                rowKey={(r) => r.name}
              />
            </div>
            <div>
              <h4>各心智词提及率</h4>
              {data.chart.length === 0 ? (
                <EmptyState reason="没有任何心智词被提问，无法作图" height={250} />
              ) : (
                <ColoredBarChart
                  data={data.chart.map((c) => ({
                    label: c.label,
                    value: c.value,
                    color: MINDWORD_STATE_COLORS[c.state] ?? COLORS.neutralBar,
                  }))}
                  series={[{ key: 'value', name: '提及率' }]}
                  orientation="horizontal"
                  valueFormat="percent"
                  valueMax={100}
                  categoryWidth={130}
                  /*
                   * 13+ categories do not fit the default 250px box — Recharts
                   * silently drops tick labels when they collide, which reads
                   * as bars belonging to the wrong row. Grow with the data.
                   */
                  height={Math.max(250, data.chart.length * 26 + 40)}
                  ariaLabel="各心智词的 AI 提及率，条形颜色对应四态分层"
                  dataTableToggle={{
                    columns: [
                      { key: 'label', label: '心智词' },
                      { key: 'state', label: '状态' },
                      { key: 'value', label: '提及率 %', align: 'right' },
                    ],
                    rows: data.chart,
                  }}
                />
              )}
            </div>
          </div>
          <Note>
            四态口径：100% 承接 / 50–99% 局部 / 1–49% 部分 / 0% 零。已提问 {data.summary.total} 类，
            其中 {data.summary.full} 类完全承接、{data.summary.zero} 类零提及。未提问的心智词标为「未采集」，不计入四态。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M2Panel;
