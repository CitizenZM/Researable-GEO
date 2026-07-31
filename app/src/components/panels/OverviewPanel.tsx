'use client';

import {
  BarChart,
  DiagnosisCard,
  EmptyState,
  KpiRow,
  Note,
  PanelSection,
  type KpiCardProps,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { BRAND_COLOR, COLORS, seriesColor } from '@/lib/tokens';
import type { VisibilityConfig } from '@/lib/config/schema';
import type { ModuleResult } from '@/lib/modules/base';
import {
  panelConfidence,
  panelData,
  type M1Data,
  type M2Data,
  type M3Data,
  type X1Data,
} from './types';

/** GEO 综合分四项构成 — max values come from config.weights.geo_score. */
const GEO_COMPONENTS = [
  { label: '出现率', key: 'appearanceScore', weight: 'appearance' },
  { label: '排位', key: 'rankScore', weight: 'rank' },
  { label: 'SoV', key: 'sovScore', weight: 'sov' },
  { label: '官网引用', key: 'officialScore', weight: 'official_cited' },
] as const;

export interface OverviewPanelProps {
  /** Suppress the panel's own title row when the page header already states it. */
  bare?: boolean;
  config: VisibilityConfig;
  m1: ModuleResult | undefined;
  m2: ModuleResult | undefined;
  m3: ModuleResult | undefined;
  x1: ModuleResult | undefined;
}

export function OverviewPanel({ config, m1, m2, m3, x1, bare }: OverviewPanelProps) {
  const d1 = panelData<M1Data>(m1);
  const d2 = panelData<M2Data>(m2);
  const d3 = panelData<M3Data>(m3);
  const dx1 = panelData<X1Data>(x1);

  // The overview is only as trustworthy as its weakest contributing module.
  const confidence = panelConfidence(m1);

  const kpis: KpiCardProps[] = [
    ...(d1?.kpis ?? []).map((k) => ({
      label: k.label,
      value: k.value,
      small: k.sub,
      accent: k.accent,
    })),
    {
      label: '零提及心智数',
      value: d2 ? String(d2.summary.zero) : '未采集',
      small: d2 ? `共 ${d2.summary.total} 类已提问` : 'M2 未产出',
      accent: 'rd' as const,
    },
  ];

  const weights = config.weights.geo_score;
  const geoData = d1
    ? GEO_COMPONENTS.map((c) => ({
        label: c.label,
        得分: Number(d1.geoBreakdown[c.key].toFixed(1)),
        // Remaining headroom stacks on top so each bar reads against its cap.
        缺口: Number((weights[c.weight] - d1.geoBreakdown[c.key]).toFixed(1)),
      }))
    : [];

  return (
    <PanelSection
      moduleId="OVER"
      bare={bare}
      anchorId="overview"
      title="总览 Overview"
      confidence={confidence}
      qualifier={`${config.brand.name} · ${config.category.name}`}
      subtitle={`${config.brand.name} 在 ${config.category.market} ${config.category.name} 赛道的 AI 可见度快照。所有数字均带口径与置信标签。`}
    >
      {d1 ? (
        <KpiRow cards={kpis} />
      ) : (
        <EmptyState reason={m1?.notCollected?.reason ?? 'M1 未产出数据，总览 KPI 不可计算'} />
      )}

      <div className="row2">
        <div>
          <h4>GEO 综合分构成（得分 vs 满分）</h4>
          {d1 ? (
            <>
              <BarChart
                small
                data={geoData}
                orientation="horizontal"
                series={[
                  { key: '得分', name: '得分', color: BRAND_COLOR, stackId: 'geo', radius: 3 },
                  { key: '缺口', name: '缺口', color: COLORS.track, stackId: 'geo', radius: 3 },
                ]}
                legend="bottom"
                categoryWidth={78}
                ariaLabel="GEO 综合分的四项构成，橙色为已得分，浅灰为距离满分的缺口"
                dataTableToggle={{
                  columns: [
                    { key: 'label', label: '构成项' },
                    { key: '得分', label: '得分', align: 'right' },
                    { key: '缺口', label: '缺口', align: 'right' },
                  ],
                  rows: geoData,
                }}
              />
              <Note>
                满分权重：出现率 {weights.appearance} · 排位 {weights.rank} · SoV {weights.sov} ·
                官网引用 {weights.official_cited}，合计 {d1.geoBreakdown.total.toFixed(1)} / 100。
              </Note>
            </>
          ) : (
            <EmptyState reason="M1 未产出 GEO 分构成" height={210} />
          )}
        </div>

        <div>
          <h4>品牌 AI 提及率对比</h4>
          {d3 && d3.chart.length > 0 ? (
            <ColoredBarChart
              small
              data={d3.chart.map((c, i) => ({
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
                rows: d3.chart,
              }}
            />
          ) : (
            <EmptyState
              reason={m3?.notCollected?.reason ?? 'M3 未产出竞品对比数据'}
              height={210}
            />
          )}
        </div>
      </div>

      <h4>核心诊断</h4>
      {dx1 && dx1.diagnoses.length > 0 ? (
        dx1.diagnoses.map((d) => (
          <DiagnosisCard key={d.title} tone={d.tone} title={d.title}>
            {d.body}
          </DiagnosisCard>
        ))
      ) : (
        <EmptyState
          reason={x1?.notCollected?.reason ?? 'X1 未产出诊断，输入指标不足'}
          height={80}
        />
      )}
    </PanelSection>
  );
}

export default OverviewPanel;
