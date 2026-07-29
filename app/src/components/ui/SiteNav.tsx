'use client';

import type { ReactNode } from 'react';
import { CrossPageLinks } from './CrossPageLinks';

export interface SiteNavLink {
  href: string;
  label: string;
}

export interface SiteNavProps {
  /** Right-aligned slot, e.g. a 样例数据 badge. */
  trailing?: ReactNode;
}

/**
 * Cross-page header for the non-report routes. The report page uses AppShell,
 * which renders its own `.topbar` with module nav — this is the lighter shell
 * for the config/run pages, styled from the same `.topbar` rules.
 */
export function SiteNav({ trailing }: SiteNavProps) {
  return (
    <header className="topbar">
      <div className="logo">
        Visibility<span>·</span>OS
      </div>
      <CrossPageLinks />
      {trailing ? <div className="sample">{trailing}</div> : null}
    </header>
  );
}

export default SiteNav;
