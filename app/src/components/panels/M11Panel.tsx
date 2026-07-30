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
import { COLORS } from '@/lib/tokens';
import { TOPIC_MATERIALITY, WEAK_RATING_THRESHOLD } from '@/lib/modules/m11-ecommerce';
import type { ModuleResult } from '@/lib/modules/base';
import { panelConfidence, panelData, panelQualifier, type PanelDataBase } from './types';

interface ProductCardRow {
  asin: string;
  brandScope: string;
  /** null ⇒ no review carried a valid 1–5 star value. */
  avgRating: number | null;
  reviewCount: number;
  unrated: number;
  verifiedShare: number;
  topTopic: string | null;
}

interface StarDistRow {
  asin: string;
  brandScope: string;
  s1: number;
  s2: number;
  s3: number;
  s4: number;
  s5: number;
  rated: number;
}

interface VocTopicRow {
  asin: string;
  topic: string;
  count: number;
  /** Already ×100 by the module. */
  share: number;
  polarity: 'pos' | 'neu' | 'neg';
}

interface BattlecardRow {
  dimension: string;
  ours: string;
  theirs: string;
  verdict: 'win' | 'lose' | 'tie' | 'unknown';
}

interface BattlecardEntry {
  ourAsin: string;
  theirAsin: string;
  rows: BattlecardRow[];
}

interface M11Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  productCards: ProductCardRow[];
  starDist: StarDistRow[];
  vocTopics: VocTopicRow[];
  battlecard: BattlecardEntry[];
}

/** Which VOC path the module reports having run. Only one of these two appears. */
const VOC_KEYWORD_FINDING_TITLE = 'VOC 主题由关键词桶生成';
const VOC_CLUSTER_FINDING_TITLE = 'VOC 主题由语义聚类生成';

/**
 * Star ramp: 5★ green → 1★ red, 3★ neutral grey.
 *
 * The hue IS the rating here — a diverging ramp anchored on the neutral middle —
 * so it must never be reassigned by stack order.
 */
const STAR_COLORS = {
  s5: COLORS.green, // #1f8a5b
  s4: COLORS.greenSoft, // #7ec89f
  s3: COLORS.neutralBarSoft, // #cbd3df
  s2: COLORS.redSoft, // #f0a3a3
  s1: COLORS.red, // #c8102e
} as const;

/** Below the psychological line the listing itself is the conversion leak. */
function ratingVariant(avg: number | null): 'g' | 'a' | 'r' | 'k' {
  if (avg == null) return 'k';
  if (avg >= 4.5) return 'g';
  if (avg >= WEAK_RATING_THRESHOLD) return 'a';
  return 'r';
}

const PRODUCT_COLUMNS: DataTableColumn<ProductCardRow>[] = [
  { key: 'asin', label: 'ASIN' },
  { key: 'brandScope', label: '主体' },
  {
    key: 'avgRating',
    label: '平均星级',
    align: 'right',
    render: (r) =>
      r.avgRating == null ? (
        <Pill variant="k">未采集</Pill>
      ) : (
        <Pill variant={ratingVariant(r.avgRating)}>{r.avgRating.toFixed(2)}</Pill>
      ),
  },
  { key: 'reviewCount', label: '有效评论', align: 'right' },
  {
    key: 'unrated',
    label: '无星级',
    align: 'right',
    // Excluded from the distribution, not deleted — showing the count keeps the
    // shrinking denominator visible.
    render: (r) => (r.unrated === 0 ? '—' : `${r.unrated} 条(已排除)`),
  },
  {
    key: 'verifiedShare',
    label: '已验证购买',
    align: 'right',
    render: (r) => `${Math.round(r.verifiedShare * 100)}%`,
  },
  {
    key: 'topTopic',
    label: '最高频 VOC 主题',
    render: (r) => r.topTopic ?? '—',
  },
];

const VOC_POLARITY_PILL: Record<VocTopicRow['polarity'], { variant: 'g' | 'k' | 'r'; text: string }> =
  {
    pos: { variant: 'g', text: '正面' },
    neu: { variant: 'k', text: '中性' },
    neg: { variant: 'r', text: '负面' },
  };

const VOC_COLUMNS: DataTableColumn<VocTopicRow>[] = [
  { key: 'asin', label: 'ASIN' },
  { key: 'topic', label: 'VOC 主题' },
  { key: 'count', label: '命中评论', align: 'right' },
  {
    key: 'share',
    label: '占比',
    align: 'right',
    // Materiality is the threshold at which the module treats a topic as a real
    // theme, so it is the only thing worth encoding with color here.
    render: (r) =>
      r.share >= TOPIC_MATERIALITY * 100 ? (
        <Pill variant="a">{r.share}%</Pill>
      ) : (
        `${r.share}%`
      ),
  },
  {
    key: 'polarity',
    label: '极性',
    render: (r) => {
      const p = VOC_POLARITY_PILL[r.polarity];
      return <Pill variant={p.variant}>{p.text}</Pill>;
    },
  },
];

const VERDICT_PILL: Record<
  BattlecardRow['verdict'],
  { variant: 'g' | 'r' | 'k'; text: string }
> = {
  win: { variant: 'g', text: '优' },
  lose: { variant: 'r', text: '劣' },
  tie: { variant: 'k', text: '平' },
  // Missing on one side is not a tie — the module is explicit about this.
  unknown: { variant: 'k', text: '不可比' },
};

const BATTLECARD_COLUMNS: DataTableColumn<BattlecardRow>[] = [
  { key: 'dimension', label: '维度' },
  { key: 'ours', label: '本品', align: 'right' },
  { key: 'theirs', label: '对位竞品', align: 'right' },
  {
    key: 'verdict',
    label: '判定',
    render: (r) => {
      const v = VERDICT_PILL[r.verdict];
      return <Pill variant={v.variant}>{v.text}</Pill>;
    },
  },
];

export interface M11PanelProps {
  module: ModuleResult | undefined;
}

export function M11Panel({ module }: M11PanelProps) {
  const data = panelData<M11Data>(module);

  const findings = module?.findings ?? [];
  const keywordPath = findings.find((f) => f.title === VOC_KEYWORD_FINDING_TITLE);
  const clusterPath = findings.find((f) => f.title === VOC_CLUSTER_FINDING_TITLE);

  return (
    <PanelSection
      moduleId="M11"
      anchorId="m11"
      title="电商实测 + VOC"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="上游可见度做得再好，落到 listing 这一步仍会流失——星级尾部与差评主题就是那道损耗。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M11 未产出数据'} />
      ) : (
        <>
          <KpiRow cards={data.kpis} />

          <h4>商品卡</h4>
          <DataTable
            columns={PRODUCT_COLUMNS}
            rows={data.productCards}
            rowKey={(r) => r.asin}
          />

          {/* Bars stack 5★ first (left); Recharts renders the legend in reverse,
              so the heading describes the bars, not the legend order. */}
          <h4>星级分布（自左向右 5★ → 1★）</h4>
          {data.starDist.length === 0 ? (
            <EmptyState reason="评论均无有效星级，分布无分母" height={250} />
          ) : (
            <StackedBar
              data={data.starDist.map((s) => ({
                label: `${s.asin} (${s.rated}条)`,
                s5: Number((s.s5 * 100).toFixed(1)),
                s4: Number((s.s4 * 100).toFixed(1)),
                s3: Number((s.s3 * 100).toFixed(1)),
                s2: Number((s.s2 * 100).toFixed(1)),
                s1: Number((s.s1 * 100).toFixed(1)),
              }))}
              series={[
                { key: 's5', name: '5★', color: STAR_COLORS.s5 },
                { key: 's4', name: '4★', color: STAR_COLORS.s4 },
                { key: 's3', name: '3★', color: STAR_COLORS.s3 },
                { key: 's2', name: '2★', color: STAR_COLORS.s2 },
                { key: 's1', name: '1★', color: STAR_COLORS.s1 },
              ]}
              categoryWidth={170}
              ariaLabel="各 ASIN 的 5 星到 1 星评论占比"
              dataTableToggle={{
                columns: [
                  { key: 'asin', label: 'ASIN' },
                  { key: 'rated', label: '有效评论', align: 'right' },
                  { key: 's5', label: '5★', align: 'right' },
                  { key: 's4', label: '4★', align: 'right' },
                  { key: 's3', label: '3★', align: 'right' },
                  { key: 's2', label: '2★', align: 'right' },
                  { key: 's1', label: '1★', align: 'right' },
                ],
                rows: data.starDist.map((s) => ({
                  asin: s.asin,
                  rated: s.rated,
                  s5: `${Math.round(s.s5 * 100)}%`,
                  s4: `${Math.round(s.s4 * 100)}%`,
                  s3: `${Math.round(s.s3 * 100)}%`,
                  s2: `${Math.round(s.s2 * 100)}%`,
                  s1: `${Math.round(s.s1 * 100)}%`,
                })),
              }}
            />
          )}

          <h4>VOC 主题占比</h4>
          {data.vocTopics.length === 0 ? (
            <EmptyState reason="评论无正文内容，VOC 主题不可计算" height={80} />
          ) : (
            <DataTable
              columns={VOC_COLUMNS}
              rows={data.vocTopics}
              rowKey={(r) => `${r.asin}-${r.topic}`}
            />
          )}

          <h4>对位战卡</h4>
          {data.battlecard.length === 0 ? (
            <EmptyState
              reason="无带均分的竞品 ASIN 可对位，战卡不可生成"
              height={80}
            />
          ) : (
            data.battlecard.map((entry) => (
              <div key={`${entry.ourAsin}-${entry.theirAsin}`}>
                <h5>
                  {entry.ourAsin} vs {entry.theirAsin}
                </h5>
                <DataTable
                  columns={BATTLECARD_COLUMNS}
                  rows={entry.rows}
                  rowKey={(r) => r.dimension}
                />
              </div>
            ))
          )}

          {/* Which VOC path ran changes how every topic number above should be
              read, so the module's own statement is surfaced verbatim. */}
          <Note>{keywordPath?.statement ?? clusterPath?.statement ?? 'VOC 主题生成路径未报告。'}</Note>

          <Note>
            星级分布与均分是已采集评论的普查（measured），分母只含带有效 1–5 星的评论——缺星级或越界的评论被排除而非按 3 星填充，
            因此星级指标的分母小于评论总数，两者不可互推。
            VOC 主题占比是「提及该维度的评论占比」，一条评论可命中多个主题，各主题占比之间不构成 100% 的划分，不可相加。
            均分低于 {WEAK_RATING_THRESHOLD.toFixed(1)} 星视为转化拖累；VOC 主题占比达到{' '}
            {Math.round(TOPIC_MATERIALITY * 100)}% 视为材料性主题。
            战卡的「对位竞品」按均分最接近选取——这是仅凭评论数据能得到的最近似货架邻居，
            并非价格或规格对位；任一侧缺失的维度判定为「不可比」而不是「平」。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M11Panel;
