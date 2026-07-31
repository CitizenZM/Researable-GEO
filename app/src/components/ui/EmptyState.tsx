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
      className="empty-state"
      style={height ? { minHeight: height } : undefined}
    >
      <div className="es-art" aria-hidden="true" />
      <div className="es-title">{title}</div>
      <div className="es-body">{reason}</div>
      {cta}
    </div>
  );
}

export default EmptyState;
