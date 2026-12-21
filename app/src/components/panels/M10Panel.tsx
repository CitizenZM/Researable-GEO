'use client';

import {
  DataTable,
  DiagnosisCard,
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

interface WordFreqRow {
  brandScope: string;
  term: string;
  count: number;
  /** Share of the scope's total tokens, already ×100 by the module. */
  share: number;
}

interface SentimentRow {
  brandScope: string;
  pos: number;
  neu: number;
  neg: number;
  docCount: number;
}

interface AdjectiveRow {
  brandScope: string;
  adjective: string;
  count: number;
  polarity: 'pos' | 'neu' | 'neg';
}

interface M10Data extends PanelDataBase {
  kpis: { label: string; value: string; sub: string; accent: KpiCardProps['accent'] }[];
  wordFreq: WordFreqRow[];
  sentimentStruct: SentimentRow[];
  adjectives: AdjectiveRow[];
  /** 语料不对称 disclaimer authored by the module. */
  corpusNote: string;
}

/** Titles the module emits for its two methodology caveats. */
const CORPUS_FINDING_TITLE = '语义分析口径说明';
const LEXICON_FINDING_TITLE = '形容词由词典匹配生成';

const WORD_FREQ_COLUMNS: DataTableColumn<WordFreqRow>[] = [
  { key: 'brandScope', label: '主体' },
  { key: 'term', label: '高频词' },
  { key: 'count', label: '出现次数', align: 'right' },
  {
    key: 'share',
    label: '占比',
    align: 'right',
    render: (r) => `${r.share}%`,
  },
];

const POLARITY_PILL: Record<AdjectiveRow['polarity'], { variant: 'g' | 'k' | 'r'; text: string }> = {
  pos: { variant: 'g', text: '正面' },
  neu: { variant: 'k', text: '中性' },
  neg: { variant: 'r', text: '负面' },
};

const ADJECTIVE_COLUMNS: DataTableColumn<AdjectiveRow>[] = [
  { key: 'brandScope', label: '主体' },
  { key: 'adjective', label: '形容词' },
  { key: 'count', label: '出现次数', align: 'right' },
  {
    key: 'polarity',
    label: '极性',
    render: (r) => {
      const p = POLARITY_PILL[r.polarity];
      return <Pill variant={p.variant}>{p.text}</Pill>;
    },
  },
];

export interface M10PanelProps {
  module: ModuleResult | undefined;
}

export function M10Panel({ module }: M10PanelProps) {
  const data = panelData<M10Data>(module);

  const findings = module?.findings ?? [];
  const corpusFinding = findings.find((f) => f.title === CORPUS_FINDING_TITLE);
  // Only present when the run fell back to the built-in lexicon; the LLM path
  // emits a differently-titled, non-caveat finding instead.
  const lexiconFinding = findings.find((f) => f.title === LEXICON_FINDING_TITLE);

  // 词频 charted per scope so two corpora of different sizes are never bar-to-bar
  // in one axis — counts across scopes are not commensurable.
  const scopes = [...new Set(data?.wordFreq.map((r) => r.brandScope) ?? [])];

  return (
    <PanelSection
      moduleId="M10"
      anchorId="m10"
      title="语义战场"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="市场用哪些词谈每个主体，以及本品的词汇在哪里与品类叙事失去交集。"
    >
      {!data ? (
        <EmptyState reason={module?.notCollected?.reason ?? 'M10 未产出数据'} />
      ) : (
        <>
          {/* 口径说明必须在任何跨主体数字之前——本品语料是自发稿, 竞品语料是第三方
              媒体, 先读到差值再读到口径就已经读错了. */}
          <DiagnosisCard tone="warn" title={`⚠ ${CORPUS_FINDING_TITLE}（读下方任何跨主体数字前必读）`}>
            <p>{corpusFinding?.statement ?? data.corpusNote}</p>
          </DiagnosisCard>

          {lexiconFinding ? (
            <DiagnosisCard tone="info" title={LEXICON_FINDING_TITLE}>
              <p>{lexiconFinding.statement}</p>
            </DiagnosisCard>
          ) : null}

          <KpiRow cards={data.kpis} />

          <h4>情感结构（各主体·词典投票）</h4>
          {data.sentimentStruct.length === 0 ? (
            <EmptyState reason="清洗后语料为空，情感结构无分母" height={250} />
          ) : (
            <StackedBar
              data={data.sentimentStruct.map((s) => ({
                label: `${s.brandScope} (${s.docCount}篇)`,
                pos: Number((s.pos * 100).toFixed(1)),
                neu: Number((s.neu * 100).toFixed(1)),
                neg: Number((s.neg * 100).toFixed(1)),
              }))}
              series={[
                { key: 'pos', name: '正面', color: COLORS.green },
                { key: 'neu', name: '中性', color: COLORS.grey },
                { key: 'neg', name: '负面', color: COLORS.red },
              ]}
              categoryWidth={170}
              ariaLabel="各主体语料的正面/中性/负面文档占比"
              dataTableToggle={{
                columns: [
                  { key: 'brandScope', label: '主体' },
                  { key: 'docCount', label: '文档数', align: 'right' },
                  { key: 'pos', label: '正面', align: 'right' },
                  { key: 'neu', label: '中性', align: 'right' },
                  { key: 'neg', label: '负面', align: 'right' },
                ],
                rows: data.sentimentStruct.map((s) => ({
                  brandScope: s.brandScope,
                  docCount: s.docCount,
                  pos: `${Math.round(s.pos * 100)}%`,
                  neu: `${Math.round(s.neu * 100)}%`,
                  neg: `${Math.round(s.neg * 100)}%`,
                })),
              }}
            />
          )}

          <h4>各主体高频词</h4>
          {scopes.map((scope) => {
            const rows = data.wordFreq.filter((r) => r.brandScope === scope);
            return (
              <div key={scope}>
                <h5>{scope}</h5>
                <ColoredBarChart
                  data={rows.map((r) => ({
                    label: r.term,
                    value: r.count,
                    // One scope per chart, so every bar is the same population —
                    // varying hue would encode nothing.
                    color: COLORS.neutralBar,
                  }))}
                  series={[{ key: 'value', name: '出现次数' }]}
                  orientation="horizontal"
                  categoryWidth={140}
                  height={Math.max(250, rows.length * 26 + 40)}
                  ariaLabel={`${scope} 语料的高频词`}
                  dataTableToggle={{
                    columns: [
                      { key: 'label', label: '高频词' },
                      { key: 'value', label: '出现次数', align: 'right' },
                    ],
                    rows: rows.map((r) => ({ label: r.term, value: r.count })),
                  }}
                />
              </div>
            );
          })}

          <h4>高频词明细</h4>
          <DataTable
            columns={WORD_FREQ_COLUMNS}
            rows={data.wordFreq}
            rowKey={(r) => `${r.brandScope}-${r.term}`}
          />

          <h4>评价形容词</h4>
          {data.adjectives.length === 0 ? (
            <EmptyState reason="语料中未命中任何评价形容词" height={80} />
          ) : (
            <DataTable
              columns={ADJECTIVE_COLUMNS}
              rows={data.adjectives}
              rowKey={(r) => `${r.brandScope}-${r.adjective}`}
            />
          )}

          <Note>
            全部语料来自 M9 四层清洗后的同口径文档——对原始记录做词频会把转载稿的同一标题当成高频语义，
            得到的是抓取伪影。词频基于简易分词与停用词表：不做词形归并（screen 与 screens 算两个词）、
            不识别复合概念（mini led 拆成两个词）、不处理否定（「not bright」贡献 bright），
            也不切分中日文。情感为文档级词典投票，无词典命中的文档计为中性——那是「没有评价用词」的诚实默认值，
            不是推断作者态度。以上全部指标标记为 estimated。
            各主体的出现次数分属不同大小的语料，不可跨主体相加或直接比大小。
          </Note>
        </>
      )}
    </PanelSection>
  );
}

export default M10Panel;
