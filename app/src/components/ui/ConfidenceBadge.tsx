import { CONFIDENCE_CLASS, type ConfidenceLevel } from '@/lib/tokens';

/**
 * IntegrityValidator point 6 (呈现校验): every number rendered at L5 must carry
 * a confidence label. A missing/unknown level renders a loud error marker rather
 * than silently degrading to an unlabeled figure.
 */
const DEFAULT_TEXT: Record<ConfidenceLevel, string> = {
  real: '真实',
  measured: '实测',
  sample: '样例',
  estimated: '推算',
};

export interface ConfidenceBadgeProps {
  level: ConfidenceLevel;
  /** Appended after a middle dot, e.g. `4引擎×11问` → `实测·4引擎×11问`. */
  qualifier?: string;
  className?: string;
}

export function ConfidenceBadge({
  level,
  qualifier,
  className,
}: ConfidenceBadgeProps) {
  const cls = CONFIDENCE_CLASS[level];

  if (!cls) {
    // Point 6 violation — never render an unlabeled number silently.
    return (
      <span
        className="badge"
        role="alert"
        data-integrity-violation="P6"
        style={{
          background: '#fbe9ec',
          color: '#c8102e',
          border: '1px dashed #c8102e',
        }}
        title="IntegrityValidator P6: 缺少置信标签，数字不得无标呈现"
      >
        ⚠ 无置信标签
      </span>
    );
  }

  const text = qualifier
    ? `${DEFAULT_TEXT[level]}·${qualifier}`
    : DEFAULT_TEXT[level];

  return (
    <span className={className ? `badge ${cls} ${className}` : `badge ${cls}`}>
      {text}
    </span>
  );
}

export default ConfidenceBadge;
