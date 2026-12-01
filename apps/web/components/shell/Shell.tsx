'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CaretRightIcon, ListIcon, SidebarSimpleIcon, XIcon, cn } from '@hakemli/ui';
import { UserMenu } from '@/components/console/UserMenu';
import { groupOf, initialOpenGroups, trail, type IconName, type NavModel } from '@/lib/nav';
import { sidebarCookie, type SidebarState } from '@/lib/sidebar';
import { Divider, IconRow, NavTree, rowClass } from './NavTree';

export type ShellProps<Id extends string> = {
  nav: NavModel<Id>;
  /** The words of every row and group, from the app's catalog. */
  labels: Record<Id, string>;
  /** The first word of the top bar's trail: the organization, or our team. */
  root: string;
  /** The row at the head of the sidebar: the organization switcher, or the team. `collapsed` is the rail. */
  header: (collapsed: boolean) => ReactNode;
  /** The switch to the other app, a row above the person. */
  switchTo: { href: string; label: string; icon: IconName };
  email: string | null;
  skip: string;
  navLabel: string;
  /** What the cookie said, so the first paint is right. */
  initial: SidebarState;
  children: ReactNode;
};

/**
 * The frame of the console and of staff ops (D-051): a sidebar on the left (260 px, or a 52 px rail), a top bar as tall as the sidebar's head with
 * the trail, and the page. On a phone the sidebar is a drawer that the top bar's menu button opens. Both frames use this
 * one shell, so the two admin surfaces share a look; only the rows and the words differ. It lives in the app, not in
 * `@hakemli/ui`, because it holds routing (`usePathname`, links) and the account menu.
 */
export function Shell<Id extends string>({ nav, labels, root, header, switchTo, email, skip, navLabel, initial, children }: ShellProps<Id>) {
  const t = useTranslations('console.sidebar');
  const pathname = usePathname();
  const sidebarId = useId();
  const [collapsed, setCollapsed] = useState(initial.collapsed);
  const [openGroups, setOpenGroups] = useState<string[]>(() => initialOpenGroups(nav, pathname, initial.groups));
  const [drawer, setDrawer] = useState(false);

  function save(next: { collapsed: boolean; groups: string[] }) {
    try {
      document.cookie = sidebarCookie(next, { secure: window.location.protocol === 'https:' });
    } catch {
      // A browser that refuses cookies keeps the state for this page only.
    }
  }

  // Arriving in a group opens it; leaving it does not close it.
  const here = groupOf(nav, pathname);
  useEffect(() => {
    setDrawer(false);
    if (here) setOpenGroups((open) => (open.includes(here) ? open : [...open, here]));
  }, [pathname, here]);

  function setCollapsedTo(next: boolean) {
    setCollapsed(next);
    save({ collapsed: next, groups: openGroups });
  }

  function toggleGroup(id: string) {
    const next = openGroups.includes(id) ? openGroups.filter((group) => group !== id) : [...openGroups, id];
    setOpenGroups(next);
    save({ collapsed, groups: next });
  }

  // In the rail a group has no room for its pages: clicking it widens the sidebar and opens it.
  function groupClicked(id: string) {
    if (!collapsed) return toggleGroup(id);
    const next = openGroups.includes(id) ? openGroups : [...openGroups, id];
    setCollapsed(false);
    setOpenGroups(next);
    save({ collapsed: false, groups: next });
  }

  const crumbs = [root, ...trail(nav, pathname).map((id) => labels[id])];

  const body = (rail: boolean, prefix: string) => (
    <>
      <NavTree nav={nav} labels={labels} pathname={pathname} collapsed={rail} openGroups={openGroups} onToggleGroup={groupClicked} idPrefix={prefix} label={navLabel} />
      <div className="mt-auto flex shrink-0 flex-col gap-1 pb-2">
        <Divider />
        <IconRow href={switchTo.href} icon={switchTo.icon} label={switchTo.label} collapsed={rail} />
        <Divider />
        <UserMenu email={email} row={{ collapsed: rail }} />
      </div>
    </>
  );

  return (
    <div className="flex min-h-dvh bg-canvas">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-30 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
        {skip}
      </a>

      <aside
        id={sidebarId}
        className={cn(
          'sticky top-0 hidden h-dvh shrink-0 flex-col overflow-hidden border-r border-line bg-chrome px-2 transition-[width] duration-200 ease-in-out md:flex',
          collapsed ? 'w-[52px]' : 'w-[260px]',
        )}
      >
        {/* The same 52 px as the top bar, so their bottom lines meet; in the rail only the button fits. */}
        <div className={cn('-mx-2 flex h-[52px] shrink-0 items-center gap-1 border-b border-line px-2', collapsed && 'justify-center')}>
          {collapsed ? (
            <ToggleButton label={t('expand')} expanded={false} controls={sidebarId} onClick={() => setCollapsedTo(false)} />
          ) : (
            <>
              {header(false)}
              <ToggleButton label={t('collapse')} expanded controls={sidebarId} onClick={() => setCollapsedTo(true)} />
            </>
          )}
        </div>
        <div className="h-2 shrink-0" />
        {body(collapsed, `${sidebarId}-side`)}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-canvas px-4 sm:px-8">
          <button
            type="button"
            aria-label={t('menu')}
            aria-haspopup="dialog"
            onClick={() => setDrawer(true)}
            className="-ms-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-wash hover:text-nav pointer-coarse:size-11 md:hidden"
          >
            <ListIcon aria-hidden className="size-5" />
          </button>
          <nav aria-label={t('breadcrumb')} className="min-w-0">
            <ol className="flex items-center gap-1.5 text-sm">
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <li key={index} className="flex min-w-0 items-center gap-1.5">
                    {index > 0 && <CaretRightIcon aria-hidden weight="bold" className="size-3 shrink-0 text-dim" />}
                    <span aria-current={last && index > 0 ? 'page' : undefined} className={cn('truncate', last && index > 0 ? 'font-medium text-ink' : 'text-muted')}>
                      {crumb}
                    </span>
                  </li>
                );
              })}
            </ol>
          </nav>
        </header>
        <main id="content" className="mx-auto w-full max-w-6xl px-4 pt-10 pb-24 sm:px-8">
          {children}
        </main>
      </div>

      <Drawer open={drawer} onClose={() => setDrawer(false)} label={navLabel}>
        <div className="-mx-2 flex h-[52px] shrink-0 items-center gap-1 border-b border-line px-2">
          {header(false)}
          <button
            type="button"
            aria-label={t('close')}
            onClick={() => setDrawer(false)}
            className={cn(rowClass(), 'size-9 w-auto shrink-0 justify-center px-0 pointer-coarse:size-11')}
          >
            <XIcon aria-hidden className="size-5 text-muted group-hover:text-nav" />
          </button>
        </div>
        <div className="h-2 shrink-0" />
        {body(false, `${sidebarId}-drawer`)}
      </Drawer>
    </div>
  );
}

function ToggleButton({ label, expanded, controls, onClick }: { label: string; expanded: boolean; controls: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} aria-expanded={expanded} aria-controls={controls} title={label} onClick={onClick} className={cn(rowClass(), 'size-9 w-auto shrink-0 justify-center px-0 pointer-coarse:size-11')}>
      <SidebarSimpleIcon aria-hidden className="size-5 text-muted group-hover:text-nav" />
    </button>
  );
}

/**
 * The phone's navigation: the sidebar in the browser's own modal `<dialog>`, which traps focus, closes on Escape and
 * gives focus back to the button that opened it. A click on the backdrop, or on a link inside, closes it too. Its
 * content is only mounted while it is open, so no id appears twice.
 */
function Drawer({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget || (event.target as HTMLElement).closest('a')) onClose();
      }}
      className={cn(
        'fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(18rem,85vw)] max-w-none flex-col overflow-hidden border-r border-line bg-chrome px-2 py-0 text-ink',
        'transition-[translate] duration-200 ease-in-out backdrop:bg-ink/25 open:flex starting:open:-translate-x-full',
      )}
    >
      {open && children}
    </dialog>
  );
}
