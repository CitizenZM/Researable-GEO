'use client';

import {
  DataTable,
  EmptyState,
  FunnelBars,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
} from '@/components/ui';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface RetentionRow {
  brandScope: string;
  raw: number;
  kept: number;
  retentionRate: number | null;
  unclassified: number;
}

interface SampleRow {
  brandScope: string;
  stage: string;
  url: string;
  reason: string;
}

interface M9Data extends PanelDataBase {
  funnel: { label: string; value: number; display: string }[];
  retention: RetentionRow[];
  samples: SampleRow[];
}

/**
 * Funnel bars darken as the corpus narrows, then the surviving corpus is green.
 * The ramp reads as "progressively filtered", which is what the stage sequence is.
 */
const FUNNEL_RAMP = [
  COLORS.slate,
  COLORS.slateMid,
  COLORS.grey,
  COLORS.brand,
  COLORS.green,
];

/** Low retention is the signal, so it must be visually loud. */
function retentionVariant(rate: number | null): 'g' | 'a' | 'r' | 'k' {
  if (rate == null) return 'k';
  if (rate >= 60) return 'g';
  if (rate >= 35) return 'a';
  return 'r';
}

const RETENTION_COLUMNS: DataTableColumn<RetentionRow>[] = [
  { key: 'brandScope', label: '主体' },
  { key: 'raw', label: '原始唯一文章', align: 'right' },
  { key: 'kept', label: '清洗后留存', align: 'right' },
  {
    key: 'retentionRate',
    label: '留存率',
    align: 'right',
    render: (r) =>
      r.retentionRate == null ? (
        <Pill variant="k">未采集</Pill>
      ) : (
        <Pill variant={retentionVariant(r.retentionRate)}>{r.retentionRate}%</Pill>
      ),
  },
  {
    key: 'unclassified',
    label: '未能判定',
    align: 'right',
    // Kept in the corpus, not deleted — surfacing the count keeps that honest.
    render: (r) => (r.unclassified === 0 ? '—' : `${r.unclassified} 篇(已保留)`),
  },
];

const SAMPLE_COLUMNS: DataTableColumn<SampleRow>[] = [
  { key: 'brandScope', label: '主体' },
  { key: 'stage', label: '剔除层', render: (r) => <Pill variant="k">{r.stage}</Pill> },
  { key: 'url', label: 'URL' },
  { key: 'reason', label: '剔除理由' },
];

export interface M9PanelProps {
  module: ModuleResult | undefined;
}

export function M9Panel({ module }: M9PanelProps) {
  const data = panelData<M9Data>(module);

  return (
    <PanelSection
      moduleId="M9"
      anchorId="m9"
      title="竞品数据清洗"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="任何竞品声量对比都必须先过同一套四层过滤，否则比的是转载量而不是内容量。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M9 未产出数据'} />
      ) : (
        <>
          <div className="row2">
            <div>
              <h4>四层清洗漏斗（本品）</h4>
              <FunnelBars
                stages={data.funnel.map((s, i) => ({
                  label: s.label,
                  value: s.value,
                  display: s.display,
                  color: FUNNEL_RAMP[Math.min(i, FUNNEL_RAMP.length - 1)],
                }))}
                max={data.funnel[0]?.value ?? 1}
              />
            </div>
            <div>
              <h4>各主体留存率（同口径）</h4>
              <DataTable
                columns={RETENTION_COLUMNS}
                rows={data.retention}
                rowKey={(r) => r.brandScope}
              />
            </div>
          </div>

          <h4>脏数据样本（可追溯）</h4>
          {data.samples.length === 0 ? (
            <EmptyState reason="四层过滤未剔除任何内容" height={80} />
          ) : (
            <DataTable
              columns={SAMPLE_COLUMNS}
              rows={data.samples.slice(0, 20)}
              rowKey={(r) => `${r.brandScope}-${r.url}`}
            />
          )}

          <Note>
            四层口径：唯一 URL → 品类词硬匹配 → 域名黑名单 → 语义相关判定 → 同标题转载去重。
            低留存率本身是信号：说明该主体的投放大量落在优惠聚合、转载与无关品类语境里。
            语义判定失败的文章一律保留而非删除，并单列计数。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M9Panel;
