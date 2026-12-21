import { Suspense, type ReactNode } from 'react';
import { AppShell } from './AppShell';
import { PageHeader, Tabs } from './PageHeader';
import { NAV_SECTIONS, type PageSpec } from '@/lib/nav';

/**
 * The frame every analytics route shares: sidebar → header → tab bar → panels.
 *
 * Kept as one component rather than repeated per route so the six pages cannot
 * drift apart, and so the `<Suspense>` boundary that `useSearchParams` requires
 * is impossible to forget — omitting it fails only at prerender time, which is
 * exactly the kind of error that should not be left to per-page discipline.
 */

export interface AnalyticsPageProps {
  spec: PageSpec;
  activeTabId: string;
  /** Sidebar badge on 处方清单. */
  prescriptionCount: number;
  brandName: string;
  categoryName: string;
  market: string;
  isSample: boolean;
  children: ReactNode;
}

/**
 * Resolve `?tab=` against a page spec. Unknown or absent values fall back to
 * the first tab rather than rendering an empty page — a bad deep link should
 * still show something real.
 */
export function resolveTab(spec: PageSpec, raw: string | string[] | undefined): string {
  const wanted = Array.isArray(raw) ? raw[0] : raw;
  return spec.tabs.some((t) => t.id === wanted) ? (wanted as string) : spec.tabs[0].id;
}

export function AnalyticsPage({
  spec,
  activeTabId,
  prescriptionCount,
  brandName,
  categoryName,
  market,
  isSample,
  children,
}: AnalyticsPageProps) {
  const navSections = NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.map((item) =>
      item.href === '/prescriptions'
        ? { ...item, badge: prescriptionCount }
        : item,
    ),
  }));

  return (
    <AppShell
      navSections={navSections}
      projectName={brandName}
      headerActions={
        <>
          <span className="chip">{brandName}</span>
          <span className="chip">{categoryName}</span>
          <span className="chip">{market}</span>
          {isSample ? <span className="sample">样例数据 SAMPLE</span> : null}
          <button type="button" className="btn btn-dark">
            导出
          </button>
        </>
      }
    >
      <PageHeader title={spec.title} subtitle={spec.subtitle} />
      {/* useSearchParams suspends — the boundary lives here so no route can
          ship without one. */}
      <Suspense fallback={<div className="tabbar-placeholder" />}>
        <Tabs tabs={spec.tabs} activeId={activeTabId} />
      </Suspense>
      {children}
    </AppShell>
  );
}

export default AnalyticsPage;
