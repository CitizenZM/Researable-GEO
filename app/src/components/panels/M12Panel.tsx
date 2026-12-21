'use client';

import {
  DataTable,
  EmptyState,
  KpiRow,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
  type KpiCardProps,
} from '@/components/ui';
import { BarChart } from '@/components/charts';
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface SerpRow {
  term: string;
  intent: string;
  monthlyVolume: number | null;
  brandPosition: number | null;
  ice: number | null;
  attackability: number;
  top3: string;
}

interface Blueprint {
  term: string;
  intent: string;
  ice: number;
  paa: string[];
  competitorsToBeat: string[];
}

interface M12Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  iceChart: { label: string; value: number }[];
  serpTable: SerpRow[];
  occupancyChart: { label: string; value: number }[];
  blueprints: Blueprint[];
  paaPool: string[];
}

const SERP_COLUMNS: DataTableColumn<SerpRow>[] = [
  { key: 'term', label: '关键词' },
  {
    key: 'intent',
    label: '意图',
    render: (r) => <Pill variant={r.intent === 'navigational' ? 'k' : 'b'}>{r.intent}</Pill>,
  },
  {
    key: 'monthlyVolume',
    label: '月搜量',
    align: 'right',
    render: (r) => (r.monthlyVolume == null ? '未采集' : r.monthlyVolume.toLocaleString()),
  },
  {
    key: 'brandPosition',
    label: '本品位次',
    align: 'right',
    // Not ranking is a real observation; unknown volume is not. Keep them distinct.
    render: (r) =>
      r.brandPosition == null ? <Pill variant="r">未上榜</Pill> : `#${r.brandPosition}`,
  },
  {
    key: 'ice',
    label: 'ICE',
    align: 'right',
    render: (r) => (r.ice == null ? '未采集' : String(r.ice)),
  },
  { key: 'attackability', label: '可攻性', align: 'right' },
  { key: 'top3', label: '前三占位' },
];

const BLUEPRINT_COLUMNS: DataTableColumn<Blueprint>[] = [
  { key: 'term', label: '目标词' },
  { key: 'ice', label: 'ICE', align: 'right' },
  {
    key: 'paa',
    label: '页面需回答的问题',
    render: (r) => (r.paa.length === 0 ? '—' : r.paa.join(' / ')),
  },
  {
    key: 'competitorsToBeat',
    label: '需超越',
    render: (r) => r.competitorsToBeat.join(', '),
  },
];

/** ICE bar color: top tier red (attack now), then brand orange, then muted. */
function iceColor(rank: number): string {
  if (rank === 0) return COLORS.redDeep;
  if (rank < 3) return COLORS.brand;
  if (rank < 6) return COLORS.brandSoft;
  return COLORS.neutralBar;
}

export interface M12PanelProps {
  module: ModuleResult | undefined;
}

export function M12Panel({ module }: M12PanelProps) {
  const data = panelData<M12Data>(module);

  return (
    <PanelSection
      moduleId="M12"
      anchorId="m12"
      title="SEO 关键词战场 + ICE"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="搜索侧的品类需求在哪里丢失，以及按 ICE 排序应该先打哪个词。"
    >
      {!data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'M12 未产出数据'}
        />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <div className="row2">
            <div>
              <h4>ICE 优先级（未上榜词）</h4>
              {data.iceChart.length === 0 ? (
                <EmptyState reason="没有可计算 ICE 的未上榜关键词" height={250} />
              ) : (
                <ColoredBarChart
                  data={data.iceChart.map((d, i) => ({ ...d, color: iceColor(i) }))}
                  series={[{ key: 'value', name: 'ICE' }]}
                  orientation="horizontal"
                  categoryWidth={150}
                  height={Math.max(250, data.iceChart.length * 26 + 40)}
                  ariaLabel="按 ICE 排序的关键词优先级"
                  dataTableToggle={{
                    columns: [
                      { key: 'label', label: '关键词' },
                      { key: 'value', label: 'ICE', align: 'right' },
                    ],
                    rows: data.iceChart,
                  }}
                />
              )}
            </div>
            <div>
              <h4>域名占位（该品类搜索侧守门人）</h4>
              {data.occupancyChart.length === 0 ? (
                <EmptyState reason="无 SERP 域名数据" height={250} />
              ) : (
                <BarChart
                  data={data.occupancyChart}
                  series={[{ key: 'value', name: '上榜词数', color: COLORS.blue }]}
                  orientation="horizontal"
                  categoryWidth={130}
                  height={Math.max(250, data.occupancyChart.length * 26 + 40)}
                  ariaLabel="各域名出现在多少个关键词的前十"
                  dataTableToggle={{
                    columns: [
                      { key: 'label', label: '域名' },
                      { key: 'value', label: '上榜词数', align: 'right' },
                    ],
                    rows: data.occupancyChart,
                  }}
                />
              )}
            </div>
          </div>

          <h4>关键词 SERP 表</h4>
          <DataTable columns={SERP_COLUMNS} rows={data.serpTable} rowKey={(r) => r.term} />

          <h4>落地页蓝图</h4>
          {data.blueprints.length === 0 ? (
            <EmptyState reason="无可生成蓝图的目标词" height={80} />
          ) : (
            <DataTable
              columns={BLUEPRINT_COLUMNS}
              rows={data.blueprints}
              rowKey={(r) => r.term}
            />
          )}

          <Note>
            ICE = √月搜量 × 卖点相关度 × 意图权重 × 可攻性。可攻性为 SERP 形态启发式（PAA
            空位加分、头部被大站占据减分），非实测值，因此本模块指标整体标注为「近似」。
            月搜量缺失的词不参与 ICE 计算，也不出现在处方清单里。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M12Panel;
