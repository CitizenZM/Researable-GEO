'use client';

import {
  DataTable,
  EmptyState,
  FunnelBars,
  KpiRow,
  MatrixHeatmap,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
} from '@/components/ui';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import {
  panelConfidence,
  panelData,
  panelQualifier,
  pct,
  num,
  type M1Data,
  type M1EngineRow,
  type SourceGapRow,
} from './types';

const ENGINE_COLUMNS: DataTableColumn<M1EngineRow>[] = [
  { key: 'engine', label: '引擎' },
  {
    key: 'mentionRate',
    label: '提及率',
    align: 'right',
    render: (r) => pct(r.mentionRate),
  },
  {
    key: 'avgRank',
    label: '平均位次',
    align: 'right',
    render: (r) => num(r.avgRank),
  },
  {
    key: 'officialCiteRate',
    label: '官网引用率',
    align: 'right',
    render: (r) => pct(r.officialCiteRate),
  },
];

const SOURCE_GAP_COLUMNS: DataTableColumn<SourceGapRow>[] = [
  { key: 'domain', label: '信源域名' },
  { key: 'citations', label: '被引用次数', align: 'right' },
  {
    key: 'brandAbsent',
    label: '主品是否缺席',
    render: (r) =>
      r.brandAbsent ? <Pill variant="r">全程缺席</Pill> : <Pill variant="g">已覆盖</Pill>,
  },
  { key: 'score', label: 'gap 分', align: 'right' },
];

/** 漏斗越上游越值钱 — colour ramps from brand orange down to neutral slate. */
/**
 * Funnel bar color encodes COVERAGE, not position.
 *
 * Colouring by array index would make the palette look meaningful while saying
 * nothing — the reader infers a ranking that isn't there. These thresholds
 * mirror the question-matrix cells so 绿/琥珀/粉 mean the same thing everywhere.
 */
function funnelColor(pct: number): string {
  if (pct >= 70) return COLORS.green;
  if (pct >= 40) return COLORS.heatMid;
  // Terracotta is reserved for "this is our brand" across the whole app, so it
  // cannot double as "low coverage" here — a 38% bar rendered in brand orange
  // read as more important than the 42% bar beside it. Use the heat ramp's low
  // stop instead, keeping the green→amber→red reading monotonic.
  if (pct > 0) return COLORS.heatLowSoft;
  return COLORS.heatLow;
}

export interface M1PanelProps {
  module: ModuleResult | undefined;
}

export function M1Panel({ module }: M1PanelProps) {
  const data = panelData<M1Data>(module);

  return (
    <PanelSection
      moduleId="M1"
      anchorId="m1"
      title="GEO / AI 可见度"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="AI 是否把品牌纳入候选集（覆盖），以及一旦纳入排在第几位（排位）。两者是不同的病。"
    >
      {!module || module.notCollected || !data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'M1 未产出数据，AI 可见度指标不可计算'}
        />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <div className="row2">
            <div>
              <h4>漏斗分层出现率（越上游越值钱）</h4>
              <FunnelBars
                max={100}
                stages={data.funnelStages.map((s, i) => ({
                  label: s.label,
                  value: s.value,
                  display: s.display,
                  color: funnelColor(s.value),
                }))}
              />
              <Note>
                口径：该漏斗层的问题中，品牌被任一引擎提及的比例。「未采集」不计入分母。
              </Note>
            </div>
            <div>
              <h4>分引擎表现</h4>
              <DataTable
                columns={ENGINE_COLUMNS}
                rows={data.perEngine}
                rowKey={(r) => r.engine}
                defaultSort={{ key: 'mentionRate', dir: 'desc' }}
              />
            </div>
          </div>

          <h4>逐问 × 引擎战场矩阵</h4>
          <MatrixHeatmap
            rowLabels={data.matrix.rowLabels}
            colLabels={data.matrix.colLabels}
            cells={data.matrix.cells}
          />
          <Note>
            #1 = 提及且进前 3 · #2 = 提及但靠后 · — = 未提及 · · = 未采集（空白单元格不是零）。
          </Note>

          <h4>Source Gap — 优先内容处方</h4>
          <DataTable
            columns={SOURCE_GAP_COLUMNS}
            rows={data.sourceGap}
            rowKey={(r) => r.domain}
            defaultSort={{ key: 'score', dir: 'desc' }}
          />
          <Note>
            gap 分 = 该域被 AI 引用次数 ×（主品全程缺席 ? 1 : 0）。已覆盖的域名 gap 分为 0。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M1Panel;
