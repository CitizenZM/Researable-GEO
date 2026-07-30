'use client';

import {
  DataTable,
  EmptyState,
  KpiRow,
  Note,
  PanelSection,
  Pill,
  StackedBar,
  type DataTableColumn,
  type KpiCardProps,
} from '@/components/ui';
import { ColoredBarChart } from './ColoredBarChart';
import { COLORS } from '@/lib/tokens';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

type MediaTier = '顶级媒体' | '垂直媒体' | '聚合转载' | '其他';

interface TierShareRow {
  brandScope: string;
  tier: MediaTier;
  count: number;
  share: number;
}

interface CadencePoint {
  date: string;
  count: number;
}

interface PerSkuRow {
  sku: string;
  count: number;
}

interface M5Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  tierShare: TierShareRow[];
  cadence: CadencePoint[];
  cadenceChart: { label: string; value: number }[];
  perSku: PerSkuRow[];
  unattributed: number;
  undatedCount: number;
}

/** Fixed tier order, so the stacked bar reads top-tier → unclassified left to right. */
const TIERS: MediaTier[] = ['顶级媒体', '垂直媒体', '聚合转载', '其他'];

/**
 * Tier colors encode editorial value, not category index: the two tiers that
 * buy real audience are green/blue, syndication is muted, unclassified is grey.
 */
const TIER_COLORS: Record<MediaTier, string> = {
  顶级媒体: COLORS.blue,
  垂直媒体: COLORS.green,
  聚合转载: COLORS.brandSoft,
  其他: COLORS.neutralBar,
};

/**
 * Cadence bar color encodes VOLUME, never position in the array.
 *
 * Thresholds are relative to the busiest day so the ramp works at any absolute
 * scale: a burst is a burst whether the peak is 4 articles or 40. Days at or
 * near the peak go red/orange; ordinary drip days stay muted so the pulses are
 * the only thing the eye lands on.
 */
function cadenceColor(count: number, peak: number): string {
  if (peak <= 0) return COLORS.neutralBar;
  const ratio = count / peak;
  if (ratio >= 0.85) return COLORS.redDeep;
  if (ratio >= 0.6) return COLORS.brand;
  if (ratio >= 0.35) return COLORS.brandSoft;
  return COLORS.neutralBar;
}

const PER_SKU_COLUMNS: DataTableColumn<PerSkuRow>[] = [
  { key: 'sku', label: '机型 / SKU' },
  {
    key: 'count',
    label: '发稿篇数',
    align: 'right',
    // Zero is a real observation over a real corpus (M5 cites the searched
    // corpus for it), so it reads as a red finding rather than a blank cell.
    render: (r) =>
      r.count === 0 ? (
        <Pill variant="r">本轮零投放</Pill>
      ) : (
        <span>{r.count}</span>
      ),
  },
];

const TIER_TABLE_COLUMNS: DataTableColumn<TierShareRow>[] = [
  { key: 'brandScope', label: '主体' },
  { key: 'tier', label: '媒体分级' },
  { key: 'count', label: '篇数', align: 'right' },
  {
    key: 'share',
    label: '占比',
    align: 'right',
    render: (r) => `${Math.round(r.share * 100)}%`,
  },
];

export interface M5PanelProps {
  module: ModuleResult | undefined;
}

export function M5Panel({ module }: M5PanelProps) {
  const data = panelData<M5Data>(module);

  // Pivot the long tierShare rows into one stacked row per 主体.
  const scopes = data ? [...new Set(data.tierShare.map((t) => t.brandScope))] : [];
  const stackRows = scopes.map((scope) => {
    const row: { label: string; [k: string]: string | number } = { label: scope };
    for (const tier of TIERS) {
      const hit = data?.tierShare.find((t) => t.brandScope === scope && t.tier === tier);
      row[tier] = Math.round((hit?.share ?? 0) * 100);
    }
    return row;
  });

  const peak = data ? Math.max(0, ...data.cadenceChart.map((c) => c.value)) : 0;

  return (
    <PanelSection
      moduleId="M5"
      anchorId="m5"
      title="PR 投放量与结构"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="发了多少、发在什么级别的媒体、发给哪个机型、以什么节奏发 —— 这是 M6 归因的驱动序列。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M5 未产出数据'} />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <h4>每日发稿节奏（颜色 = 当日发稿量，深色为脉冲日）</h4>
          {data.cadenceChart.length === 0 ? (
            <EmptyState
              reason="PR 记录缺 publishedAt, 无法构建日级发稿节奏序列"
              height={250}
            />
          ) : (
            <ColoredBarChart
              data={data.cadenceChart.map((c) => ({
                ...c,
                color: cadenceColor(c.value, peak),
              }))}
              series={[{ key: 'value', name: '发稿篇数' }]}
              orientation="vertical"
              height={Math.max(250, data.cadenceChart.length * 8 + 60)}
              ariaLabel="按日期排列的每日发稿量，颜色深浅编码当日发稿量"
              dataTableToggle={{
                columns: [
                  { key: 'label', label: '日期' },
                  { key: 'value', label: '发稿篇数', align: 'right' },
                ],
                rows: data.cadenceChart,
              }}
            />
          )}

          <div className="row2">
            <div>
              <h4>媒体分级结构（各主体 100% 堆叠）</h4>
              {stackRows.length === 0 ? (
                <EmptyState reason="无媒体分级数据" height={250} />
              ) : (
                <StackedBar
                  data={stackRows}
                  series={TIERS.map((tier) => ({
                    key: tier,
                    name: tier,
                    color: TIER_COLORS[tier],
                  }))}
                  categoryWidth={120}
                  ariaLabel="各主体投放在四个媒体分级上的占比"
                  dataTableToggle={{
                    columns: TIER_TABLE_COLUMNS,
                    rows: data.tierShare,
                  }}
                />
              )}
            </div>
            <div>
              <h4>分级明细</h4>
              <DataTable
                columns={TIER_TABLE_COLUMNS}
                rows={data.tierShare}
                rowKey={(r) => `${r.brandScope}-${r.tier}`}
              />
            </div>
          </div>

          <h4>机型发稿表（本品）</h4>
          {data.perSku.length === 0 ? (
            <EmptyState reason="config 未登记 product_skus, 无法做机型级拆分" height={80} />
          ) : (
            <DataTable
              columns={PER_SKU_COLUMNS}
              rows={data.perSku}
              rowKey={(r) => r.sku}
            />
          )}

          <Note>
            机型归属只认标题里出现的显式 SKU/机型 token —— 从品类词反推会把泛品类稿算进旗舰机型，
            让 per_sku 看起来像一份真实的预算分配。本轮 {data.unattributed} 篇未归到任何机型。
            缺 publishedAt 的 {data.undatedCount} 篇不进日节奏序列（也不落到运行日，以免制造虚假脉冲），
            因此总量与节奏两组指标分母不同，不可互推。媒体分级来自可审计的域名映射表，
            未收录的域名归为「其他」而非按域名字符串猜测层级。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M5Panel;
</content>
</invoke>
