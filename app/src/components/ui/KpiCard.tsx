import type { ReactNode } from 'react';

/** br=brand, bl=blue, gr=green, am=amber, rd=red — mirrors globals.css `.kpi .c.*`. */
export type KpiAccent = 'br' | 'bl' | 'gr' | 'am' | 'rd';

export interface KpiCardProps {
  label: ReactNode;
  value: ReactNode;
  /** Sub-line rendered in `<small>`; use it to carry the 口径 / source note. */
  small?: ReactNode;
  accent?: KpiAccent;
  /** Inline color override for the big number (e.g. brand orange). */
  valueColor?: string;
  title?: string;
}

export function KpiCard({
  label,
  value,
  small,
  accent,
  valueColor,
  title,
}: KpiCardProps) {
  return (
    <div className={accent ? `c ${accent}` : 'c'} title={title}>
      <div className="l">{label}</div>
      <div className="n" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {small ? <small>{small}</small> : null}
    </div>
  );
}

export default KpiCard;
