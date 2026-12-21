'use client';

import Link from 'next/link';
import { Note, PanelSection, Pill } from '@/components/ui';
import type { ConfidenceLevel } from '@/lib/tokens';

/**
 * One row per module the engine registered. Serializable by construction — the
 * page resolves the owning route with `pageForModule()` on the server and hands
 * over a plain href, because functions cannot cross the server/client boundary.
 */
export interface ModuleCoverageRow {
  moduleId: string;
  title: string;
  collected: boolean;
  /** Present only when the module bailed out; this is its own stated reason. */
  reason: string | null;
  metricCount: number;
  findingCount: number;
  /** Deep link to the page + tab that owns this module, if any owns it. */
  href: string | null;
}

export interface ModuleCoverageCardProps {
  rows: ModuleCoverageRow[];
  confidence: ConfidenceLevel;
}

export function ModuleCoverageCard({ rows, confidence }: ModuleCoverageCardProps) {
  const missing = rows.filter((r) => !r.collected);

  return (
    <PanelSection
      moduleId="COV"
      anchorId="coverage"
      title="模块采集覆盖"
      confidence={confidence}
      subtitle={`${rows.length - missing.length} / ${rows.length} 个模块本轮产出了指标；${missing.length} 个报告未采集。`}
    >
      <table>
        <thead>
          <tr>
            <th>模块</th>
            <th>状态</th>
            <th>指标</th>
            <th>发现</th>
            <th>说明 / 去处</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.moduleId}>
              <td style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>
                {row.moduleId.toUpperCase()}
              </td>
              <td>
                {row.collected ? (
                  <Pill variant="g">已分析</Pill>
                ) : (
                  <Pill variant="a">未采集</Pill>
                )}
              </td>
              {/* Not-collected modules show an em dash, never 0 — zero metrics
                  and no attempt are different claims. */}
              <td>{row.collected ? row.metricCount : '—'}</td>
              <td>{row.collected ? row.findingCount : '—'}</td>
              <td>
                {row.collected ? (
                  row.href ? (
                    <Link href={row.href}>{row.title} →</Link>
                  ) : (
                    row.title
                  )
                ) : (
                  <span style={{ color: 'var(--sub)' }}>{row.reason ?? '未说明原因'}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <Note>
        未采集的模块不补 0，也不给结论——缺失就是缺失，且缺失的原因由模块自己声明，不由本页推断。
      </Note>
    </PanelSection>
  );
}

export default ModuleCoverageCard;
