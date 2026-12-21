'use client';

export interface ErrorStateProps {
  /** Human-readable cause. Required — an error must never be silent. */
  reason: string;
  title?: string;
  onRetry?: () => void;
  retryLabel?: string;
  height?: number;
}

export function ErrorState({
  reason,
  title = '加载失败',
  onRetry,
  retryLabel = '重试',
  height,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: height ?? 120,
        border: '1px solid #f3c0c9',
        borderLeft: '4px solid #c8102e',
        borderRadius: 11,
        background: '#fff8f9',
        padding: '18px 16px',
        textAlign: 'center',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 13, color: '#c8102e' }}>
        {title}
      </div>
      <div style={{ fontSize: 11.5, color: '#616a79' }}>{reason}</div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          style={{
            fontSize: 12,
            fontFamily: 'inherit',
            border: '1px solid #e6e9f0',
            borderRadius: 8,
            background: '#fff',
            color: '#1a1e27',
            padding: '4px 12px',
            cursor: 'pointer',
          }}
        >
          {retryLabel}
        </button>
      ) : null}
    </div>
  );
}

export default ErrorState;
