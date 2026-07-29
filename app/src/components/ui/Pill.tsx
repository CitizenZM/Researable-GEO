import type { ReactNode } from 'react';

/** g=green, a=amber, r=red, k=neutral, b=blue — mirrors globals.css `.p-*`. */
export type PillVariant = 'g' | 'a' | 'r' | 'k' | 'b';

export interface PillProps {
  variant?: PillVariant;
  children: ReactNode;
  title?: string;
}

export function Pill({ variant = 'k', children, title }: PillProps) {
  return (
    <span className={`pill p-${variant}`} title={title}>
      {children}
    </span>
  );
}

export default Pill;
