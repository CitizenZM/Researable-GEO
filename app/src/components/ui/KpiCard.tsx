import type { ReactNode } from 'react';

/** br=brand, bl=blue, gr=green, am=amber, rd=red — mirrors globals.css `.kpi .c.*`. */
export type KpiAccent = 'br' | 'bl' | 'gr' | 'am' | 'rd';

export interface KpiCardProps {
  label: ReactNode;
  value: ReactNode;
  /** Sub-line rendered in `<small>`; use it to carry the 口径 / source note. */
  small?: ReactNode;
  /**
   * Alias for `small`. Every analysis module emits its KPI sub-line as `sub`,
   * and TypeScript cannot catch the mismatch because the objects reach KpiRow
   * through a variable (excess-property checks only fire on literals). Silently
   * dropping it hid exactly the provenance notes this system exists to show —
   * "词典投票·estimated", "关键词桶·estimated". Accept both spellings here rather
   * than renaming the field across every module payload.
   */
  sub?: ReactNode;
  accent?: KpiAccent;
  /** Inline color override for the big number (e.g. brand orange). */
  valueColor?: string;
  title?: string;
}

export function KpiCard({
  label,
  value,
  small,
  sub,
  accent,
  valueColor,
  title,
}: KpiCardProps) {
  const subLine = small ?? sub;
  return (
    <div className={accent ? `c ${accent}` : 'c'} title={title}>
      <div className="l">{label}</div>
      <div className="n" style={valueColor ? { color: valueColor } : undefined}>
        {value}
      </div>
      {subLine ? <small>{subLine}</small> : null}
    </div>
  );
}

export default KpiCard;
