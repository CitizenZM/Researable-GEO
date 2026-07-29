'use client';

import {
  DataTable,
  DiagnosisCard,
  EmptyState,
  Note,
  PanelSection,
  type DataTableColumn,
} from '@/components/ui';
import type { ModuleResult } from '@/lib/modules/base';
import {
  panelConfidence,
  panelData,
  panelQualifier,
  type X1ConvergenceRow,
  type X1Data,
} from './types';

const CONVERGENCE_COLUMNS: DataTableColumn<X1ConvergenceRow>[] = [
  { key: 'domain', label: '收敛信源域名' },
  { key: 'score', label: '合并 gap 分', align: 'right' },
];

export interface X1PanelProps {
  module: ModuleResult | undefined;
}

export function X1Panel({ module }: X1PanelProps) {
  const data = panelData<X1Data>(module);

  return (
    <PanelSection
      moduleId="X1"
      anchorId="x1"
      title="跨模块诊断引擎"
      confidence={panelConfidence(module)}
      qualifier={panelQualifier(module)}
      subtitle="三条收敛规则跑在其它模块的指标之上。每条诊断都声明它缺了哪些模块，部分数据不会被当作完整结论呈现。"
    >
      {!module || module.notCollected || !data ? (
        <EmptyState
          reason={module?.notCollected?.reason ?? 'X1 未产出数据，跨模块诊断不成立'}
        />
      ) : (
        <>
          {data.diagnoses.length === 0 ? (
            <EmptyState reason="没有任何一条诊断规则的输入指标可用" />
          ) : (
            data.diagnoses.map((d) => (
              <DiagnosisCard key={d.title} tone={d.tone} title={d.title}>
                {d.body}
              </DiagnosisCard>
            ))
          )}

          <h4>诊断收敛点 — 跨模块合并后的最高杠杆信源</h4>
          {data.convergence.length === 0 ? (
            <EmptyState reason="没有跨模块收敛的信源缺口" height={80} />
          ) : (
            <DataTable
              columns={CONVERGENCE_COLUMNS}
              rows={data.convergence}
              rowKey={(r) => r.domain}
              defaultSort={{ key: 'score', dir: 'desc' }}
            />
          )}

          {data.missingModules.length > 0 ? (
            <Note>
              以下模块数据缺失，上述诊断的影响面相应收窄：{data.missingModules.join('、')}。
            </Note>
          ) : null}
        </>
      )}
    </PanelSection>
  );
}

export default X1Panel;
