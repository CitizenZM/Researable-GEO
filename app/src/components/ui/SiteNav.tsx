'use client';

import type { ReactNode } from 'react';
import { AppShell } from './AppShell';
import { PageHeader } from './PageHeader';
import { NAV_SECTIONS } from '@/lib/nav';

export interface SiteNavLink {
  href: string;
  label: string;
}

export interface SiteNavProps {
  /** Right-aligned slot, e.g. a 样例数据 badge. */
  trailing?: ReactNode;
  /** Serif H1. Omit on pages that render their own heading. */
  title?: string;
  subtitle?: string;
  children?: ReactNode;
}

/**
 * Shell for the non-analytics routes (configs, trends, run status).
 *
 * It renders the same `NAV_SECTIONS` sidebar as the analytics pages rather than
 * a reduced route list: a sidebar that changes shape when you navigate reads as
 * a different app, and these pages are not a different app. The prescription
 * badge is the one thing it cannot show — that count comes from a run, which
 * these pages do not all load — so the item simply renders without a badge
 * instead of displaying a fabricated number.
 */
export function SiteNav({ trailing, title, subtitle, children }: SiteNavProps) {
  return (
    <AppShell
      navSections={NAV_SECTIONS}
      projectName="Visibility·OS"
      headerActions={trailing ? <span className="sample">{trailing}</span> : undefined}
    >
      {title ? <PageHeader title={title} subtitle={subtitle ?? ''} /> : null}
      {children}
    </AppShell>
  );
}

export default SiteNav;
