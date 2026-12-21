import type { CSSProperties, ReactNode } from 'react';

export type DiagnosisTone = 'warn' | 'ok' | 'info';

export interface DiagnosisCardProps {
  tone: DiagnosisTone;
  title: ReactNode;
  children?: ReactNode;
  style?: CSSProperties;
}

export function DiagnosisCard({
  tone,
  title,
  children,
  style,
}: DiagnosisCardProps) {
  return (
    <div className={`diag ${tone}`} style={style}>
      <div className="t">{title}</div>
      {children}
    </div>
  );
}

export default DiagnosisCard;
