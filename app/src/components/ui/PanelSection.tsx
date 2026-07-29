import type { ReactNode } from 'react';
import type { ConfidenceLevel } from '@/lib/tokens';
import { ConfidenceBadge } from './ConfidenceBadge';

export interface PanelSectionProps {
  /** Module id, e.g. `M1`, `X2`, `OVER`. Also used as the DOM anchor id. */
  moduleId: string;
  title: string;
  confidence: ConfidenceLevel;
  qualifier?: string;
  subtitle?: ReactNode;
  /** Override the anchor id when it differs from the module chip text. */
  anchorId?: string;
  children?: ReactNode;
}

export function PanelSection({
  moduleId,
  title,
  confidence,
  qualifier,
  subtitle,
  anchorId,
  children,
}: PanelSectionProps) {
  return (
    <section className="sec" id={anchorId ?? moduleId.toLowerCase()}>
      <div className="sechd">
        <span className="mid">{moduleId}</span>
        <h2>{title}</h2>
        <ConfidenceBadge level={confidence} qualifier={qualifier} />
      </div>
      {subtitle ? <div className="subtitle">{subtitle}</div> : null}
      {children}
    </section>
  );
}

export default PanelSection;
