'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CrossPageLinks } from './CrossPageLinks';

export interface NavItem {
  /** Target section DOM id (without `#`). */
  id: string;
  label: string;
  /** Mono module chip, e.g. `M1`. Omitted for 总览. */
  mid?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export interface AppShellProps {
  navGroups: NavGroup[];
  /** Brand / category / window selects rendered inside the sticky topbar. */
  topbarControls?: ReactNode;
  /** Sample-data badge slot (right-aligned via `.sample`). */
  sampleBadge?: ReactNode;
  logo?: ReactNode;
  children: ReactNode;
}

const MOBILE_QUERY = '(max-width: 1000px)';

export function AppShell({
  navGroups,
  topbarControls,
  sampleBadge,
  logo,
  children,
}: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeId, setActiveId] = useState<string>(
    navGroups[0]?.items[0]?.id ?? '',
  );
  const navRef = useRef<HTMLElement | null>(null);

  const allIds = navGroups.flatMap((g) => g.items.map((i) => i.id));
  const idKey = allIds.join('|');

  // Scroll-spy: the band between 45% from the top and 50% from the bottom is
  // the "reading line"; whichever section intersects it owns the nav highlight.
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

  const handleNavClick = useCallback(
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
      if (
        typeof window !== 'undefined' &&
        window.matchMedia(MOBILE_QUERY).matches
      ) {
        setDrawerOpen(false);
      }
    },
    [],
  );

  return (
    <>
      <header className="topbar">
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
        <div className="logo">{logo ?? <>Visibility<span>·</span>OS</>}</div>
        <CrossPageLinks />
        {topbarControls}
        {sampleBadge ? <div className="sample">{sampleBadge}</div> : null}
      </header>

      <div className="layout">
        <aside
          id="nav"
          ref={navRef}
          className={drawerOpen ? 'nav-drawer open' : 'nav-drawer'}
          aria-label="模块导航"
        >
          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="grp">{group.label}</div>
              {group.items.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className={item.id === activeId ? 'active' : undefined}
                  aria-current={item.id === activeId ? 'true' : undefined}
                  onClick={(e) => handleNavClick(e, item.id)}
                >
                  {item.mid ? <span className="mid">{item.mid}</span> : null}
                  {item.label}
                </a>
              ))}
            </div>
          ))}
        </aside>

        {drawerOpen ? (
          <div
            className="nav-scrim"
            role="presentation"
            onClick={() => setDrawerOpen(false)}
          />
        ) : null}

        <main>{children}</main>
      </div>
    </>
  );
}

export default AppShell;
