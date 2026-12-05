'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Page chrome for a routed analytics view.
 *
 * The old single-scroll report identified a section by an `<h2>` plus a module
 * chip. A route needs a stronger statement of what question the page answers,
 * so the title is a serif H1 with the subtitle carrying the honest scope note
 * ("同一分母下的对比", "滞后相关", …) that used to be buried in a panel footer.
 */

export interface PageHeaderProps {
  title: string;
  subtitle: string;
  /** Right-aligned slot, e.g. run metadata chips or an export button. */
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <header className="page-head">
      <div className="page-head-text">
        <h1 className="page-title">{title}</h1>
        <p className="page-sub">{subtitle}</p>
      </div>
      {actions ? <div className="page-head-actions">{actions}</div> : null}
    </header>
  );
}

export interface TabDescriptor {
  id: string;
  label: string;
}

export interface TabsProps {
  tabs: TabDescriptor[];
  /**
   * Currently selected tab id. Resolved on the server so the first paint is
   * already correct; this component only needs it to draw the underline.
   */
  activeId: string;
}

/**
 * Underline tab bar.
 *
 * Tabs are links, not buttons: the selected view is part of the URL (`?tab=`),
 * so a tab is shareable, back-button-able and server-renderable. Preserving the
 * rest of the query string means a tab switch never silently drops a filter.
 */
export function Tabs({ tabs, activeId }: TabsProps) {
  const pathname = usePathname();
  const params = useSearchParams();

  if (tabs.length < 2) return null;

  return (
    <nav className="tabbar" aria-label="视图切换">
      {tabs.map((tab) => {
        const next = new URLSearchParams(params.toString());
        next.set('tab', tab.id);
        const active = tab.id === activeId;
        const qs = next.toString();

        return (
          <Link
            key={tab.id}
            href={qs ? `${pathname}?${qs}` : pathname}
            className={active ? 'tab active' : 'tab'}
            aria-current={active ? 'page' : undefined}
            scroll={false}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default PageHeader;
