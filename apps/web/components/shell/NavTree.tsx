import Link from 'next/link';
import {
  ArrowsLeftRightIcon,
  CaretRightIcon,
  ChartBarIcon,
  ClipboardTextIcon,
  DatabaseIcon,
  GearIcon,
  ListChecksIcon,
  UsersThreeIcon,
  cn,
  type Icon,
} from '@hakemli/ui';
import { isUnder, type IconName, type NavGroup, type NavModel } from '@/lib/nav';

const ICONS: Record<IconName, Icon> = {
  studies: ClipboardTextIcon,
  reports: ChartBarIcon,
  panel: UsersThreeIcon,
  data: DatabaseIcon,
  settings: GearIcon,
  quality: ListChecksIcon,
  switch: ArrowsLeftRightIcon,
};

/**
 * A row of the sidebar (D-051): 32 px, a 20 px icon one notch dimmer than the 14 px label. Hover washes the row and turns
 * both blue at once; the page you are on is filled for the whole row. In the rail only the icon shows, in a 36 px square.
 */
export const rowClass = (state: { current?: boolean; here?: boolean; rail?: boolean } = {}) =>
  cn(
    'group flex w-full items-center rounded-md text-start text-sm font-medium whitespace-nowrap focus-visible:-outline-offset-2 pointer-coarse:min-h-11',
    state.rail ? 'h-9 justify-center' : 'h-8 gap-2.5 px-2',
    state.current ? 'bg-select text-nav' : cn('hover:bg-wash hover:text-nav', state.here ? 'text-nav' : 'text-ink'),
  );

const iconClass = (state: { current?: boolean; here?: boolean } = {}) =>
  cn('size-5 shrink-0 group-hover:text-nav', state.current || state.here ? 'text-nav' : 'text-muted');

/** The words of a row: in the rail they stay for a screen reader, and the browser shows them as a tooltip. */
const labelClass = (collapsed: boolean) => (collapsed ? 'sr-only' : 'min-w-0 truncate');

export function Divider() {
  return <div aria-hidden className="-mx-2 my-2 shrink-0 border-t border-line" />;
}

/** A link row with an icon: the sections, and the switch to the other app. */
export function IconRow({ href, icon, label, collapsed, current = false, tourId }: { href: string; icon: IconName; label: string; collapsed: boolean; current?: boolean; tourId?: string }) {
  const Glyph = ICONS[icon];
  return (
    <Link href={href} aria-current={current ? 'page' : undefined} title={collapsed ? label : undefined} data-tour={tourId} className={rowClass({ current, rail: collapsed })}>
      <Glyph aria-hidden className={iconClass({ current })} />
      <span className={labelClass(collapsed)}>{label}</span>
    </Link>
  );
}

function GroupRow<Id extends string>({
  group,
  label,
  labels,
  pathname,
  collapsed,
  open,
  onToggle,
  idPrefix,
}: {
  group: NavGroup<Id>;
  label: string;
  labels: Record<Id, string>;
  pathname: string;
  collapsed: boolean;
  open: boolean;
  onToggle: () => void;
  idPrefix: string;
}) {
  const Glyph = ICONS[group.icon];
  const here = group.children.some((child) => isUnder(pathname, child.href)) || isUnder(pathname, group.base);
  const listId = `${idPrefix}-${group.id}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={collapsed ? false : open}
        aria-controls={collapsed ? undefined : listId}
        title={collapsed ? label : undefined}
        data-tour={group.id}
        onClick={onToggle}
        // In the rail a group with the page in it is filled like a page; expanded, only its words turn blue.
        className={rowClass({ current: collapsed && here, here: !collapsed && here, rail: collapsed })}
      >
        <Glyph aria-hidden className={iconClass({ current: collapsed && here, here: !collapsed && here })} />
        <span className={labelClass(collapsed)}>{label}</span>
        {!collapsed && <CaretRightIcon aria-hidden weight="bold" className={cn('ms-auto size-3.5 shrink-0 transition-transform duration-150', open ? 'rotate-90' : 'rtl:rotate-180', here ? 'text-nav' : 'text-muted')} />}
      </button>
      {!collapsed && (
        <ul id={listId} hidden={!open} className="mt-1 flex flex-col gap-1">
          {group.children.map((child) => {
            const current = isUnder(pathname, child.href);
            return (
              <li key={child.id}>
                <Link href={child.href} aria-current={current ? 'page' : undefined} className={cn(rowClass({ current }), 'ps-[38px] font-normal')}>
                  <span className="min-w-0 truncate">{labels[child.id]}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/**
 * The sidebar's rows: the sections, a divider, then the groups that open on a click (D-051). It is the same list in the
 * wide sidebar, the rail and the phone's drawer; `collapsed` only takes the words out of sight. It owns no state:
 * which groups are open comes in, and a click goes out.
 */
export function NavTree<Id extends string>({
  nav,
  labels,
  pathname,
  collapsed,
  openGroups,
  onToggleGroup,
  idPrefix,
  label,
}: {
  nav: NavModel<Id>;
  labels: Record<Id, string>;
  pathname: string;
  collapsed: boolean;
  openGroups: readonly string[];
  onToggleGroup: (id: Id) => void;
  idPrefix: string;
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden">
      <ul className="flex flex-col gap-1">
        {nav.main.map((entry) =>
          entry.kind === 'link' ? (
            <li key={entry.id}>
              <IconRow href={entry.href} icon={entry.icon} label={labels[entry.id]} collapsed={collapsed} current={isUnder(pathname, entry.href)} tourId={entry.id} />
            </li>
          ) : null,
        )}
      </ul>
      {nav.groups.length > 0 && <Divider />}
      <ul className="flex flex-col gap-1">
        {nav.groups.map((group) => (
          <GroupRow
            key={group.id}
            group={group}
            label={labels[group.id]}
            labels={labels}
            pathname={pathname}
            collapsed={collapsed}
            open={openGroups.includes(group.id)}
            onToggle={() => onToggleGroup(group.id)}
            idPrefix={idPrefix}
          />
        ))}
      </ul>
    </nav>
  );
}
