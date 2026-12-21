'use client';

import {
  DataTable,
  EmptyState,
  KpiCard,
  KpiRow,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import type { CommunitySurfaceType } from '@/lib/modules/m13-community';
import { panelConfidence, panelData, panelQualifier, pct, type PanelDataBase } from './types';

interface M13PlatformRow {
  platform: string;
  citations: number;
  brandPresent: boolean;
  type: CommunitySurfaceType;
}

interface M13ActionableRow {
  platform: string;
  type: CommunitySurfaceType;
  citations: number;
  action: string;
}

interface M13Data extends PanelDataBase {
  platforms: M13PlatformRow[];
  communityShare: number;
  actionable: M13ActionableRow[];
}

const SURFACE_LABEL: Readonly<Record<CommunitySurfaceType, string>> = {
  community: '社区',
  video: '视频',
};

const ACTIONABLE_COLUMNS: DataTableColumn<M13ActionableRow>[] = [
  { key: 'platform', label: '平台' },
  {
    key: 'type',
    label: 'surface',
    render: (r) => (
      <Pill variant={r.type === 'video' ? 'b' : 'a'}>{SURFACE_LABEL[r.type]}</Pill>
    ),
  },
  { key: 'citations', label: '被引用次数', align: 'right' },
  { key: 'action', label: '切入动作' },
];

export interface M13PanelProps {
  module: ModuleResult | undefined;
}

export function M13Panel({ module }: M13PanelProps) {
  const data = panelData<M13Data>(module);

  return (
    <PanelSection
      moduleId="M13"
      anchorId="m13"
      title="社区 & 视频 surface"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="AI 引用的真人共识场在哪里，以及其中哪些场主品全程缺席。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M13 未产出数据'} />
      ) : (
        <>
          <KpiRow>
            <KpiCard
              label="社区/视频引用占比"
              value={pct(data.communityShare)}
              small="社区+视频引用 / 全部引用（同答案同域只记一次）"
              accent={data.communityShare > 0.25 ? 'br' : 'bl'}
            />
            <KpiCard
              label="被引用 surface 数"
              value={String(data.platforms.length)}
              small="本轮出现在证据链中的社区/视频平台"
              accent="bl"
            />
            <KpiCard
              label="主品缺席的 surface"
              value={String(data.actionable.length)}
              small="被引用但回答中从未提及主品"
              accent={data.actionable.length > 0 ? 'rd' : 'gr'}
            />
          </KpiRow>

          <h4>社区/视频引用分布（按主品是否在场着色）</h4>
          {data.platforms.length === 0 ? (
            <EmptyState reason="本轮引用中未出现社区/视频 surface" height={250} />
          ) : (
            <ColoredBarChart
              data={data.platforms.map((p) => ({
                label: p.platform,
                value: p.citations,
                // Color encodes actionability: absence is the lever, so absent
                // platforms take brand orange and in-场 platforms recede to grey.
                color: p.brandPresent ? COLORS.neutralBar : COLORS.brand,
              }))}
              series={[{ key: 'value', name: '引用次数' }]}
              orientation="horizontal"
              categoryWidth={150}
              height={Math.max(250, data.platforms.length * 26 + 40)}
              ariaLabel="各社区/视频平台被 AI 引用的次数，橙色表示主品缺席"
              dataTableToggle={{
                columns: [
                  { key: 'label', label: '平台' },
                  { key: 'value', label: '引用次数', align: 'right' },
                  { key: 'brand', label: '主品' },
                ],
                rows: data.platforms.map((p) => ({
                  label: p.platform,
                  value: p.citations,
                  brand: p.brandPresent ? '在场' : '缺席',
                })),
              }}
            />
          )}

          <h4>本周可切入清单</h4>
          {data.actionable.length === 0 ? (
            <EmptyState
              reason="被引用的社区/视频 surface 中主品均已在场，本周无缺席可切入项"
              height={80}
            />
          ) : (
            <DataTable
              columns={ACTIONABLE_COLUMNS}
              rows={data.actionable}
              rowKey={(r) => r.platform}
            />
          )}

          <Note>
            口径：同一条回答内命中同一域名的多个 URL 只记一次，与 M4 / M1 一致；分母为
            全部引用，不只是社区引用。本模块产出的建议均为
            <strong>单引擎（GEO-only）</strong>：社区帖与视频页的权重留在平台自身，
            通常不会像自有内容那样把 Google 排名传导回品牌站，因此这些动作只应记在
            AI 可见度账上，不能计入 SEO 收益。缺席（实测为 0 次同现）与未采集
            （平台根本未进入证据链、不会出现在本表）在此严格区分。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M13Panel;
