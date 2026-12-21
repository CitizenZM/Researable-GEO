import type { ReactNode } from 'react';
import { KpiCard, type KpiCardProps } from './KpiCard';

export interface KpiRowProps {
  /** Declarative form — pass card specs and let the row render them. */
  cards?: (KpiCardProps & { key?: string })[];
  /** Composition form — pass `<KpiCard>` children directly. */
  children?: ReactNode;
}

export function KpiRow({ cards, children }: KpiRowProps) {
  return (
    <div className="kpi">
      {cards?.map((card, i) => (
        <KpiCard key={card.key ?? `${String(card.label)}-${i}`} {...card} />
      ))}
      {children}
    </div>
  );
}

export default KpiRow;
