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
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS } from '@/lib/tokens';
import { SINGLE_CREATOR_RISK_THRESHOLD } from '@/lib/modules/m7-kol';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface CreatorRow {
  creator: string;
  /** null ⇒ every one of this creator's videos lacked a view count. */
  views: number | null;
  videos: number;
  brandMentioned: boolean;
}

interface CommunityRow {
  name: string;
  threads: number;
  brandMentioned: boolean;
}

interface M7Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  creators: CreatorRow[];
  creatorChart: { label: string; value: number }[];
  communities: CommunityRow[];
  /** Top1 creator's share of known brand video views. null ⇒ no denominator. */
  concentration: number | null;
}

const CREATOR_COLUMNS: DataTableColumn<CreatorRow>[] = [
  { key: 'creator', label: '达人 / 频道' },
  {
    key: 'views',
    label: '播放量',
    align: 'right',
    // A missing view count is a collection gap, not zero reach — the module
    // excludes these from the concentration denominator for the same reason.
    render: (r) =>
      r.views == null ? <Pill variant="k">未采集</Pill> : r.views.toLocaleString(),
  },
  { key: 'videos', label: '视频数', align: 'right' },
  {
    key: 'brandMentioned',
    label: '提及品牌',
    render: (r) =>
      r.brandMentioned ? <Pill variant="g">已提及</Pill> : <Pill variant="k">未提及</Pill>,
  },
];

const COMMUNITY_COLUMNS: DataTableColumn<CommunityRow>[] = [
  { key: 'name', label: '社区' },
  { key: 'threads', label: '品类帖数', align: 'right' },
  {
    key: 'brandMentioned',
    label: '品牌在场',
    // 零提及 is the finding this table exists to expose, so it gets the loud pill.
    render: (r) =>
      r.brandMentioned ? <Pill variant="g">在场</Pill> : <Pill variant="r">零提及</Pill>,
  },
];

export interface M7PanelProps {
  module: ModuleResult | undefined;
}

export function M7Panel({ module }: M7PanelProps) {
  const data = panelData<M7Data>(module);

  // Color encodes the risk, not the ranking: only when one creator carries more
  // than half the brand's known views does that bar become the finding, and only
  // then is it red. Below the threshold no single bar is structurally special,
  // so the whole chart stays brand-neutral.
  const singleCreatorRisk =
    data?.concentration != null && data.concentration > SINGLE_CREATOR_RISK_THRESHOLD;

  const creatorBars =
    data?.creatorChart.map((d, i) => ({
      ...d,
      color: singleCreatorRisk && i === 0 ? COLORS.redDeep : COLORS.neutralBar,
    })) ?? [];

  return (
    <PanelSection
      moduleId="M7"
      anchorId="m7"
      title="达人与社区腿"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="品牌的视频存在感实际挂在几个人身上，以及哪些社区在讨论品类却从不提品牌。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M7 未产出数据'} />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <h4>达人播放量分布</h4>
          {creatorBars.length === 0 ? (
            <EmptyState
              reason="所有达人视频均缺播放量，播放量分布无分母"
              height={250}
            />
          ) : (
            <ColoredBarChart
              data={creatorBars}
              series={[{ key: 'value', name: '播放量' }]}
              orientation="horizontal"
              categoryWidth={170}
              height={Math.max(250, creatorBars.length * 26 + 40)}
              ariaLabel="各达人的品牌视频播放量"
              dataTableToggle={{
                columns: [
                  { key: 'label', label: '达人' },
                  { key: 'value', label: '播放量', align: 'right' },
                ],
                rows: data.creatorChart,
              }}
            />
          )}
          {singleCreatorRisk ? (
            <Note>
              红色柱是单点风险所在：该频道一人占已知播放量的{' '}
              {Math.round((data.concentration ?? 0) * 100)}%，超过{' '}
              {Math.round(SINGLE_CREATOR_RISK_THRESHOLD * 100)}% 阈值。颜色标的是结构脆弱性，
              不是排名——其余柱一律中性灰。
            </Note>
          ) : null}

          <h4>达人明细</h4>
          <DataTable
            columns={CREATOR_COLUMNS}
            rows={data.creators}
            rowKey={(r) => r.creator}
          />

          <h4>社区讨论分布</h4>
          {data.communities.length === 0 ? (
            <EmptyState
              reason="本轮未采集社区帖 (source_type=reddit)，社区腿指标不可计算"
              height={80}
            />
          ) : (
            <DataTable
              columns={COMMUNITY_COLUMNS}
              rows={data.communities}
              rowKey={(r) => r.name}
            />
          )}

          <Note>
            达人集中度 = Top1 达人播放量 / 所有<strong>已采到播放量</strong>的达人播放量之和。
            缺播放量的达人被排除在分母外而不是按 0 计入，否则会虚高 Top1 占比、凭空造出一条风险结论；
            因此集中度口径与「覆盖达人数」的全量口径不同，两者不可互推。
            社区侧「零提及」指抓取到的帖子里没有一条提到品牌，是抽样结论而非该社区的全量事实。
            本模块直接读平台供给侧，与 M13（AI 引擎实际引用了哪些 surface）口径不同：
            M13 看起来正常，M7 仍可能显示品牌离丢掉整个视频腿只差一个频道。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M7Panel;
