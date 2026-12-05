'use client';

import {
  DataTable,
  DiagnosisCard,
  EmptyState,
  KpiRow,
  LineChart,
  Note,
  PanelSection,
  type DataTableColumn,
  type KpiCardProps,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface LagBar {
  label: string;
  value: number;
  highlight: boolean;
}

interface DualSeriesPoint {
  date: string;
  prVolume: number;
  prRolling: number;
  searchHeat: number;
}

interface M6Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  lagChart: LagBar[];
  peakLag: number;
  peakR: number;
  seriesLength: number;
  dualSeries: DualSeriesPoint[];
  trackedTerms: string[];
}

/** The module's own fallback when config is not threaded down (schema default). */
const DEFAULT_CAUSATION_THRESHOLD = 0.6;

/**
 * Lag bar color encodes ONE thing: is this the argmax of the scan.
 *
 * Every other bar stays muted. Ramping the non-peak bars by |r| would invite
 * reading a second-best lag as a finding, when the scan only supports the peak.
 */
function lagColor(highlight: boolean): string {
  return highlight ? COLORS.brand : COLORS.neutralBar;
}

const SERIES_COLUMNS: DataTableColumn<DualSeriesPoint>[] = [
  { key: 'date', label: '日期' },
  { key: 'prVolume', label: '当日发稿', align: 'right' },
  { key: 'prRolling', label: '发稿量(7日滚动)', align: 'right' },
  { key: 'searchHeat', label: '搜索热度', align: 'right' },
];

export interface M6PanelProps {
  module: ModuleResult | undefined;
  /**
   * `config.integrity_rules.causation_r_threshold`. Passed in rather than read
   * from the module payload, because the panel's job is to hold the number to
   * the SAME threshold the IntegrityValidator used on the finding text.
   */
  causationThreshold?: number;
}

export function M6Panel({ module, causationThreshold }: M6PanelProps) {
  const data = panelData<M6Data>(module);
  const threshold = causationThreshold ?? DEFAULT_CAUSATION_THRESHOLD;
  const belowThreshold = data ? Math.abs(data.peakR) < threshold : false;

  return (
    <PanelSection
      moduleId="M6"
      anchorId="m6"
      title="滞后相关归因"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="发稿量（7 日滚动）与搜索热度在 lag 0–14 上的相关扫描，峰值 lag 即传导窗口的量级读数。"
    >
      {!data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'M6 未产出数据'}
        />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          {/*
            The module already softens its own finding text below threshold.
            The panel must not undo that by putting a bare r on screen — the
            caveat is rendered before the chart, not after it.
          */}
          {belowThreshold ? (
            <DiagnosisCard tone="warn" title="相关·非因果（|r| 未达阈值）">
              峰值相关 r={data.peakR.toFixed(2)}，|r| = {Math.abs(data.peakR).toFixed(2)} &lt;
              阈值 {threshold}。本轮只能陈述两条序列在 lag={data.peakLag} 天上的同期形态，
              不能读成「发稿带来了搜索热度上升」。同一窗口内的季节性、竞品动作、站内广告
              都会产生同样的相位关系。请勿按当前 lag 排投放节奏，先把序列拉长再复核。
            </DiagnosisCard>
          ) : (
            <DiagnosisCard tone="info" title="相关达阈值，仍非因果证明">
              峰值 r={data.peakR.toFixed(2)} ≥ 阈值 {threshold}，因此结论文本保留了传导方向的
              表述。但相关强度只排除了「纯噪声」这一种解释，并不排除共同外因 —— 按 lag=
              {data.peakLag} 天排期属于可操作假设，不是已验证的因果链。
            </DiagnosisCard>
          )}

          <div className="row2">
            <div>
              <h4>滞后扫描（发稿后第 N 天，Pearson r）</h4>
              {data.lagChart.length === 0 ? (
                <EmptyState reason="滞后扫描无有效相关点" height={250} />
              ) : (
                <ColoredBarChart
                  data={data.lagChart.map(({ highlight, ...b }) => ({
                    ...b,
                    // Relabel lagN → the plain-language axis the spec asks for.
                    label: b.label.replace(/^lag/, ''),
                    // `highlight` is destructured out: it is a boolean, and
                    // ColoredBarDatum's index signature only admits string|number.
                    // Its only job is choosing the colour, which happens here.
                    color: lagColor(highlight),
                  }))}
                  series={[{ key: 'value', name: 'Pearson r' }]}
                  orientation="vertical"
                  height={280}
                  ariaLabel="lag 0 到 14 天上发稿量与搜索热度的 Pearson 相关系数，峰值以品牌橙高亮"
                  dataTableToggle={{
                    columns: [
                      { key: 'label', label: '发稿后第 N 天' },
                      { key: 'value', label: 'Pearson r', align: 'right' },
                    ],
                    rows: data.lagChart,
                  }}
                />
              )}
              <Note>
                横轴为「发稿后第 N 天」，纵轴为该滞后下的 Pearson r。橙色柱为峰值
                lag={data.peakLag}，其余为灰 —— 次优 lag 不构成结论。
              </Note>
            </div>
            <div>
              <h4>发稿量 vs 搜索热度（对齐窗口）</h4>
              {data.dualSeries.length === 0 ? (
                <EmptyState reason="对齐窗口无数据点" height={250} />
              ) : (
                <LineChart
                  data={data.dualSeries.map((p) => ({
                    label: p.date,
                    prRolling: p.prRolling,
                    searchHeat: p.searchHeat,
                  }))}
                  series={[
                    { key: 'prRolling', name: '发稿量(7日滚动)', isOwnBrand: true },
                    { key: 'searchHeat', name: '搜索热度' },
                  ]}
                  ariaLabel="发稿量七日滚动均值与搜索热度在对齐窗口上的两条曲线"
                  dataTableToggle={{
                    columns: SERIES_COLUMNS,
                    rows: data.dualSeries,
                  }}
                />
              )}
            </div>
          </div>

          <h4>对齐序列明细（{data.seriesLength} 个日点）</h4>
          <DataTable
            columns={SERIES_COLUMNS}
            rows={data.dualSeries}
            rowKey={(r) => r.date}
          />

          <Note>
            驱动序列为 7 日<strong>后视</strong>滚动均值（规格要求的「发稿量7日滚动」）。后视窗口会把
            驱动自身的峰值延后约 window/2 天，从而把 argmax lag 拉得比真实传导延迟更<strong>早</strong>
            —— 因此峰值 lag 是窗口量级指标，不是精确天数，结论文本一律写作「约 N 天」。
            对齐只取两条序列的重叠区间：区间外有一条序列缺失，把缺失当 0 会凭空制造出
            本模块正要检验的那种同步。跟踪词：{data.trackedTerms.join('、') || '—'}。
            相关阈值 {threshold} 来自 config.integrity_rules.causation_r_threshold。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M6Panel;
