'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface CrossPageLink {
  href: string;
  label: string;
}

/** The top-level routes of the app. */
export const CROSS_PAGE_LINKS: CrossPageLink[] = [
  { href: '/', label: '报告' },
  { href: '/trends', label: '趋势' },
  { href: '/configs', label: '配置' },
  { href: '/configs/new', label: '新建配置' },
];

/**
 * Route links rendered inside the dark `.topbar`. Shared by AppShell (report
 * page) and SiteNav (config/run pages) so both headers agree.
 */
export function CrossPageLinks() {
  const pathname = usePathname();

  return (
    <nav aria-label="主导航" style={{ display: 'flex', gap: 8 }}>
      {CROSS_PAGE_LINKS.map((link) => {
        const active =
          link.href === '/' ? pathname === '/' : pathname === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? 'page' : undefined}
            className="chip"
            style={{
              textDecoration: 'none',
              background: active ? 'var(--blue)' : undefined,
              color: active ? '#fff' : undefined,
              borderColor: active ? 'var(--blue)' : undefined,
            }}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default CrossPageLinks;
