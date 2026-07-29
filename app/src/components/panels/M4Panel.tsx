'use client';

import {
  DataTable,
  DiagnosisCard,
  DoughnutChart,
  EmptyState,
  KpiCard,
  KpiRow,
  Note,
  PanelSection,
  Pill,
  type DataTableColumn,
} from '@/components/ui';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import type { SourceType } from '@/lib/modules/m4-sources';
import { panelConfidence, panelData, panelQualifier, pct, type PanelDataBase } from './types';

interface M4TypeShareRow {
  label: SourceType;
  value: number;
  share: number;
}

interface M4PlatformRow {
  domain: string;
  citations: number;
  type: SourceType;
  brandPresent: boolean;
}

interface M4Data extends PanelDataBase {
  typeShare: M4TypeShareRow[];
  topPlatforms: M4PlatformRow[];
  officialEvidenceRate: number;
}

/**
 * Slice color encodes the remediation path, not the array position: 品牌基建 is
 * owned real estate (brand orange), editorial authority is blue/purple, community
 * consensus is green, retail is amber, and unclassified stays grey so an
 * unrecognised domain never masquerades as a known source type.
 */
const TYPE_COLOR: Readonly<Record<SourceType, string>> = {
  垂直评测: COLORS.blue,
  顶级媒体: COLORS.purple,
  社交社区: COLORS.green,
  品牌基建: COLORS.brand,
  电商渠道: COLORS.amber,
  其他: COLORS.grey,
};

const PLATFORM_COLUMNS: DataTableColumn<M4PlatformRow>[] = [
  { key: 'domain', label: '平台域名' },
  {
    key: 'type',
    label: '信源类型',
    render: (r) => (
      <Pill variant={r.type === '品牌基建' ? 'b' : r.type === '其他' ? 'k' : 'a'}>
        {r.type}
      </Pill>
    ),
  },
  { key: 'citations', label: '引用次数', align: 'right' },
  {
    key: 'brandPresent',
    label: '主品是否在场',
    // brandPresent is always a measured boolean on rows the module emitted — a
    // domain absent from the corpus does not appear here at all.
    render: (r) =>
      r.brandPresent ? <Pill variant="g">在场</Pill> : <Pill variant="r">缺席</Pill>,
  },
];

export interface M4PanelProps {
  module: ModuleResult | undefined;
}

export function M4Panel({ module }: M4PanelProps) {
  const data = panelData<M4Data>(module);

  return (
    <PanelSection
      moduleId="M4"
      anchorId="m4"
      title="信源结构分析"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="AI 在本品类信任哪一类证据 — 决定内容投放该买评测、买媒体，还是去挣社区共识。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M4 未产出数据'} />
      ) : (
        <>
          <KpiRow>
            <KpiCard
              label="官网证据承接率"
              value={pct(data.officialEvidenceRate)}
              small="引用了官网的回答 / 有效回答"
              accent={data.officialEvidenceRate === 0 ? 'rd' : 'br'}
            />
            <KpiCard
              label="被引用域名数"
              value={String(data.topPlatforms.length)}
              small="TOP 15 展示，按引用次数排序"
              accent="bl"
            />
            <KpiCard
              label="信源类型数"
              value={String(data.typeShare.length)}
              small="本轮引用中实际出现的类型"
              accent="bl"
            />
          </KpiRow>

          {data.officialEvidenceRate === 0 ? (
            <DiagnosisCard tone="warn" title="官网从未进入证据链（critical）">
              本轮全部有效回答中，官网引用次数为 0 — AI 组织答案时从未抵达品牌自有站点。
              这意味着品牌对自身叙述的控制权完全让渡给第三方信源：官网改版、卖点更新、
              新品页上线在 AI 侧不产生任何回声。修复顺序应先于任何投放动作。
            </DiagnosisCard>
          ) : null}

          <div className="row2">
            <div>
              <h4>信源类型占比</h4>
              <DoughnutChart
                data={data.typeShare.map((t) => ({
                  label: t.label,
                  value: t.value,
                  color: TYPE_COLOR[t.label],
                }))}
                ariaLabel="AI 引用按信源类型的占比"
                valueFormat={(v) => `${v} 次`}
                dataTableToggle={{
                  columns: [
                    { key: 'label', label: '信源类型' },
                    { key: 'value', label: '引用次数', align: 'right' },
                    { key: 'share', label: '占比', align: 'right' },
                  ],
                  rows: data.typeShare.map((t) => ({
                    label: t.label,
                    value: t.value,
                    share: pct(t.share),
                  })),
                }}
              />
            </div>
            <div>
              <h4>TOP 引用平台</h4>
              {data.topPlatforms.length === 0 ? (
                <EmptyState reason="本轮引用中无可归属的平台域名" height={250} />
              ) : (
                <DataTable
                  columns={PLATFORM_COLUMNS}
                  rows={data.topPlatforms}
                  rowKey={(r) => r.domain}
                />
              )}
            </div>
          </div>

          <Note>
            计数口径：同一条回答内命中同一域名的多个 URL 只记一次（多URL只记一次），
            与 M1 的 official_cite_rate 口径一致，因此「引用次数」上限为有效回答条数，
            而非页面链接总数。未出现在本轮引用中的信源类型不参与占比计算，也不会以 0
            的形式出现在环图里 — 未采集与实测为零在本模块中始终区分。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M4Panel;
