'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { CROSS_PAGE_LINKS, type CrossPageLink } from './routes';

export { CROSS_PAGE_LINKS };
export type { CrossPageLink };

/**
 * Inline route links. Since the redesign the primary route nav lives in the
 * AppShell sidebar (which consumes `CROSS_PAGE_LINKS` directly); this remains
 * for any inline/secondary placement that needs the same list.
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
            style={
              active
                ? {
                    background: 'var(--surface-active)',
                    color: 'var(--ink)',
                    borderColor: 'var(--border-strong)',
                  }
                : undefined
            }
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default CrossPageLinks;
