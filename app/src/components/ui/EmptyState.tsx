import type { ReactNode } from 'react';

/**
 * IntegrityValidator point 5 (缺失校验): missing data is labeled, never defaulted
 * and never rendered blank. `reason` is required — the UI must always say WHY.
 */
export interface EmptyStateProps {
  /** e.g. 「该源未采集 / 需第 2 轮」. */
  reason: string;
  title?: string;
  cta?: ReactNode;
  /** Match the chart box height it replaces so layout does not shift. */
  height?: number;
}

export function EmptyState({
  reason,
  title = '暂无数据',
  cta,
  height,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: height ?? 120,
        border: '1px dashed #e6e9f0',
        borderRadius: 11,
        background: '#fbfcfe',
        padding: '18px 16px',
        textAlign: 'center',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 13, color: '#616a79' }}>
        {title}
      </div>
      <div style={{ fontSize: 11.5, color: '#9aa3b2' }}>{reason}</div>
      {cta}
    </div>
  );
}

export default EmptyState;
