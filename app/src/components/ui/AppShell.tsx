'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface NavItem {
  /** Target section DOM id (without `#`) for in-page anchor items. */
  id?: string;
  /** Route href for cross-page items. Mutually exclusive with `id`. */
  href?: string;
  label: string;
  /** Mono module chip, e.g. `M1`. Omitted for 总览. */
  mid?: string;
  badge?: string | number;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Alias — the reference spec calls these sections. */
export type NavSection = NavGroup;

export interface AppShellProps {
  /** Sidebar nav. `navSections` is the preferred name; `navGroups` kept for
   *  the existing report-page call site. */
  navSections?: NavSection[];
  navGroups?: NavGroup[];
  projectName?: string;
  userName?: string;
  userEmail?: string;
  /** Right side of the sticky content header. */
  headerActions?: ReactNode;
  /** Legacy slots, folded into `headerActions` when that prop is absent. */
  topbarControls?: ReactNode;
  sampleBadge?: ReactNode;
  logo?: ReactNode;
  children: ReactNode;
}

const MOBILE_QUERY = '(max-width: 1000px)';

function initials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  // CJK names have no spaces — take the leading character rather than
  // producing an empty string from a whitespace split.
  const parts = trimmed.split(/\s+/);
  if (parts.length > 1) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return trimmed.slice(0, 1).toUpperCase();
}

export function AppShell({
  navSections,
  navGroups,
  // Our own product name. Pages that know the audited brand pass it instead,
  // so the switcher reads like a project selector rather than a wordmark.
  projectName = 'Visibility·OS',
  userName,
  userEmail,
  headerActions,
  topbarControls,
  sampleBadge,
  logo,
  children,
}: AppShellProps) {
  const sections = useMemo(
    () => navSections ?? navGroups ?? [],
    [navSections, navGroups],
  );

  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();

  const anchorIds = useMemo(
    () =>
      sections.flatMap((g) =>
        g.items.filter((i) => i.id && !i.href).map((i) => i.id as string),
      ),
    [sections],
  );
  const idKey = anchorIds.join('|');

  const [activeId, setActiveId] = useState<string>(anchorIds[0] ?? '');

  // Scroll-spy: the band between 45% from the top and 50% from the bottom is
  // the "reading line"; whichever section intersects it owns the highlight.
  useEffect(() => {
    const ids = idKey ? idKey.split('|') : [];
    if (ids.length === 0) return;

    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = entry.target.id;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        // Keep document order rather than intersection-callback order.
        const first = ids.find((id) => visible.has(id));
        if (first) setActiveId(first);
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 },
    );

    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [idKey]);

  // Close drawer on Escape.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const closeIfMobile = useCallback(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia(MOBILE_QUERY).matches
    ) {
      setDrawerOpen(false);
    }
  }, []);

  const handleAnchorClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
      e.preventDefault();
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveId(id);
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `#${id}`);
        }
      }
      closeIfMobile();
    },
    [closeIfMobile],
  );

  const actions = headerActions ?? (
    <>
      {topbarControls}
      {sampleBadge ? <span className="sample">{sampleBadge}</span> : null}
    </>
  );

  return (
    <div className="app">
      <aside
        id="nav"
        className={drawerOpen ? 'sidebar open' : 'sidebar'}
        aria-label="模块导航"
      >
        <div className="sidebar-head">
          <span className="fav" aria-hidden="true">
            {initials(projectName)}
          </span>
          <span className="proj">{logo ?? projectName}</span>
          <span className="chev" aria-hidden="true">
            ⌄
          </span>
        </div>

        <nav className="sidebar-nav">
          {sections.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => {
                const isRoute = Boolean(item.href);
                const active = isRoute
                  ? item.href === '/'
                    ? pathname === '/'
                    : pathname === item.href
                  : item.id === activeId;

                const inner = (
                  <>
                    {item.mid ? <span className="mid">{item.mid}</span> : null}
                    <span className="nav-label">{item.label}</span>
                    {item.badge !== undefined ? (
                      <span className="nav-badge">{item.badge}</span>
                    ) : null}
                  </>
                );

                const cls = active ? 'nav-item active' : 'nav-item';

                return isRoute ? (
                  <Link
                    key={item.href}
                    href={item.href as string}
                    className={cls}
                    aria-current={active ? 'page' : undefined}
                    onClick={closeIfMobile}
                  >
                    {inner}
                  </Link>
                ) : (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className={cls}
                    aria-current={active ? 'true' : undefined}
                    onClick={(e) => handleAnchorClick(e, item.id as string)}
                  >
                    {inner}
                  </a>
                );
              })}
            </div>
          ))}
        </nav>

        {userName ? (
          <div className="sidebar-foot">
            <span className="avatar" aria-hidden="true">
              {initials(userName)}
            </span>
            <span className="who">
              <span className="nm">{userName}</span>
              {userEmail ? <span className="em">{userEmail}</span> : null}
            </span>
          </div>
        ) : null}
      </aside>

      {drawerOpen ? (
        <div
          className="nav-scrim"
          role="presentation"
          onClick={() => setDrawerOpen(false)}
        />
      ) : null}

      <div className="content">
        <header className="content-head">
          <button
            type="button"
            className="burger"
            aria-label={drawerOpen ? '关闭导航' : '打开导航'}
            aria-expanded={drawerOpen}
            aria-controls="nav"
            onClick={() => setDrawerOpen((v) => !v)}
          >
            ☰
          </button>
          <label className="search-pill">
            <span className="sr-only">搜索</span>
            <input type="search" placeholder="Find anything…" />
            <span className="kbd" aria-hidden="true">
              ⌘K
            </span>
          </label>
          <div className="head-actions">{actions}</div>
        </header>

        <main>{children}</main>
      </div>
    </div>
  );
}

export default AppShell;
