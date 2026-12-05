'use client';

import {
  DataTable,
  EmptyState,
  KpiRow,
  LineChart,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
  type KpiCardProps,
  type LineDatum,
  type LineSeries,
} from '@/components/ui';
import { BRAND_COLOR, lineSeriesColor } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface BsrPoint {
  brandScope: string;
  date: string;
  bsr: number;
}

interface ClosureRow {
  brandScope: string;
  bsrDelta: number | null;
  searchLift: number | null;
  closed: boolean;
  correlationR: number | null;
  points: number;
}

interface M8Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  searchChart: { date: string; value: number }[];
  bsrChart: BsrPoint[];
  closure: ClosureRow[];
  searchLift: number | null;
}

const CLOSURE_COLUMNS: DataTableColumn<ClosureRow>[] = [
  { key: 'brandScope', label: '主体' },
  {
    key: 'bsrDelta',
    label: 'BSR 变化（正 = 榜位改善）',
    align: 'right',
    render: (r) =>
      r.bsrDelta == null ? (
        <Pill variant="k">未采集</Pill>
      ) : (
        <Pill variant={r.bsrDelta > 0 ? 'g' : 'r'}>{(r.bsrDelta * 100).toFixed(1)}%</Pill>
      ),
  },
  {
    key: 'searchLift',
    // Labelled 品类级 because this figure is NOT per-brand: the trend source
    // tracks shared category terms, so every row carries the same value. An
    // unqualified per-row number would read as brand-specific demand lift.
    label: '搜索热度提升（品类级·全行共用）',
    align: 'right',
    render: (r) => (r.searchLift == null ? '未采集' : `${r.searchLift.toFixed(2)}×`),
  },
  {
    key: 'correlationR',
    label: '同日相关 r',
    align: 'right',
    render: (r) => (r.correlationR == null ? '未采集' : r.correlationR.toFixed(2)),
  },
  { key: 'points', label: 'BSR 点数', align: 'right' },
  {
    key: 'closed',
    label: '闭环判定',
    render: (r) =>
      r.bsrDelta == null || r.searchLift == null ? (
        <Pill variant="k">不可判定</Pill>
      ) : r.closed ? (
        <Pill variant="g">成立</Pill>
      ) : (
        <Pill variant="r">未成立</Pill>
      ),
  },
];

export interface M8PanelProps {
  module: ModuleResult | undefined;
  /** Own brand name — decides which BSR line renders in brand orange. */
  brandName: string;
}

export function M8Panel({ module, brandName }: M8PanelProps) {
  const data = panelData<M8Data>(module);

  // Pivot the long BSR payload into one column per 主体, keyed by date.
  const bsrScopes = data ? [...new Set(data.bsrChart.map((p) => p.brandScope))] : [];
  const bsrDates = data ? [...new Set(data.bsrChart.map((p) => p.date))].sort() : [];
  const bsrRows: LineDatum[] = bsrDates.map((date) => {
    const row: LineDatum = { label: date };
    for (const scope of bsrScopes) {
      const hit = data?.bsrChart.find((p) => p.brandScope === scope && p.date === date);
      // Absent day stays null — LineChart connectNulls bridges the gap without
      // pretending the rank was 0 (which on a BSR axis would read as #1).
      row[scope] = hit ? hit.bsr : null;
    }
    return row;
  });

  // Own brand orange; competitors take the multi-hue LINE palette (overlapping
  // lines cannot be told apart by position, unlike labelled bars).
  let competitorIndex = 0;
  const bsrSeries: LineSeries[] = bsrScopes.map((scope) => {
    const own = scope === brandName;
    return {
      key: scope,
      name: scope,
      isOwnBrand: own,
      color: own ? BRAND_COLOR : lineSeriesColor(false, competitorIndex++),
    };
  });

  return (
    <PanelSection
      moduleId="M8"
      anchorId="m8"
      title="竞品对打战役"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="搜索热度与榜位放在同一窗口上，检验闭环是否成立：热度起来了，榜位有没有跟上。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M8 未产出数据'} />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <div className="row2">
            <div>
              <h4>搜索热度（全部跟踪词合计）</h4>
              {data.searchChart.length === 0 ? (
                <EmptyState reason="trend 记录不含可解析日级数据点" height={250} />
              ) : (
                <LineChart
                  data={data.searchChart.map((p) => ({ label: p.date, value: p.value }))}
                  series={[{ key: 'value', name: '搜索热度', isOwnBrand: true }]}
                  yLabel="热度指数"
                  ariaLabel="窗口内全部跟踪词合计的每日搜索热度"
                  dataTableToggle={{
                    columns: [
                      { key: 'date', label: '日期' },
                      { key: 'value', label: '搜索热度', align: 'right' },
                    ],
                    rows: data.searchChart,
                  }}
                />
              )}
            </div>
            <div>
              <h4>BSR（对数轴 · 倒置，向上 = 榜位上升）</h4>
              {bsrRows.length === 0 ? (
                <EmptyState reason="ecom 记录不含可解析 BSR 日级数据点" height={250} />
              ) : (
                <LineChart
                  data={bsrRows}
                  series={bsrSeries}
                  // BSR spans orders of magnitude and improves DOWNWARD. Without
                  // both flags the chart draws improvement as a decline — the
                  // axis config is load-bearing, not cosmetic.
                  logScale
                  reversedY
                  yLabel="BSR（越低越好）"
                  valueFormat={(v) => `#${Math.round(v)}`}
                  ariaLabel="各主体 BSR 走势，对数刻度且纵轴倒置，曲线向上代表榜位上升"
                  dataTableToggle={{
                    columns: [
                      { key: 'brandScope', label: '主体' },
                      { key: 'date', label: '日期' },
                      { key: 'bsr', label: 'BSR', align: 'right' },
                    ],
                    rows: data.bsrChart,
                  }}
                />
              )}
            </div>
          </div>

          <h4>闭环判定表</h4>
          <DataTable
            columns={CLOSURE_COLUMNS}
            rows={data.closure}
            rowKey={(r) => r.brandScope}
          />

          <Note>
            闭环 = 搜索热度上行 <strong>且</strong> 榜位改善，两条腿缺一不可 —— 只有热度没有榜位
            是「注意力没转化」，不是半个成功。BSR 采用 (旧 − 新)/旧 的符号约定，因此正值代表榜位改善。
            <strong>同向变动只是共变，不构成「投放驱动了销量」的证明</strong>：同一窗口内的季节性、
            竞品缺货、站内广告加投都会产生完全相同的曲线形状。BSR 纵轴为对数刻度且倒置，
            因为 BSR 跨数量级且数值下降才是变好；线性升序轴会把改善画成下滑。
            序列不足 {'≥4'} 点的主体标为未采集，而不是拿一次快照当趋势。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M8Panel;
