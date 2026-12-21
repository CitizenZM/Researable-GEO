'use client';

import Link from 'next/link';
import { EmptyState, Note, PanelSection, Pill } from '@/components/ui';
import type { ConfidenceLevel } from '@/lib/tokens';
import type { Prescription } from '@/lib/modules/x2-prescriptions';

const SHOWN = 5;

export interface TopPrescriptionsCardProps {
  prescriptions: Prescription[];
  confidence: ConfidenceLevel;
}

/**
 * The five highest-priority actions, as a landing-page summary.
 *
 * Deliberately a *preview*, not a second implementation of the table: no
 * sorting, no filtering, no status editing — those live on /prescriptions,
 * and duplicating them here would mean two places to keep honest. The count in
 * the footer link states the full total so the truncation is never mistaken for
 * the whole list.
 */
export function TopPrescriptionsCard({
  prescriptions,
  confidence,
}: TopPrescriptionsCardProps) {
  const top = [...prescriptions]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, SHOWN);

  return (
    <PanelSection
      moduleId="X2"
      anchorId="top-prescriptions"
      title="优先处方"
      confidence={confidence}
      subtitle="按优先级排序的前 5 条行动项。"
    >
      {top.length === 0 ? (
        <EmptyState
          title="没有可执行的处方"
          reason="本轮所有模块都未产出建议——要么全部未采集，要么没有任何指标越过触发阈值。处方不会为了填满页面而被凭空生成。"
          height={140}
        />
      ) : (
        <>
          <table className="presc">
            <thead>
              <tr>
                <th>行动</th>
                <th>目标 surface</th>
                <th>证据模块</th>
                <th>优先级</th>
              </tr>
            </thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.id}>
                  <td>{p.action}</td>
                  <td>{p.targetSurface ?? '—'}</td>
                  <td style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>
                    {p.sourceModules.map((m) => m.toUpperCase()).join(' + ')}
                  </td>
                  <td>
                    <Pill variant={p.priority >= 80 ? 'r' : p.priority >= 60 ? 'a' : 'k'}>
                      {p.priority}
                    </Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 10 }}>
            <Link href="/prescriptions">
              查看全部 {prescriptions.length} 条处方 →
            </Link>
          </div>
        </>
      )}

      <Note>
        这里只展示前 {SHOWN} 条。优先级由产出模块的指标强度决定，不是人工排序；完整清单（含状态、双引擎标记与导出）在处方清单页。
      </Note>
    </PanelSection>
  );
}

export default TopPrescriptionsCard;
