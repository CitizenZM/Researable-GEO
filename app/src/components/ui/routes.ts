/**
 * Top-level routes of the app.
 *
 * Deliberately its own module with no `'use client'` directive: server
 * components (src/app/page.tsx) import this list to build the sidebar. Pulling
 * it through the client barrel instead turns it into a client-reference proxy,
 * and `.filter` on a proxy fails at build time.
 */
export interface CrossPageLink {
  href: string;
  label: string;
}

export const CROSS_PAGE_LINKS: CrossPageLink[] = [
  { href: '/', label: '报告' },
  { href: '/trends', label: '趋势' },
  { href: '/configs', label: '配置' },
  { href: '/configs/new', label: '新建配置' },
];
