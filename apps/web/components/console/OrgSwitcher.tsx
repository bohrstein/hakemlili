'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { Membership } from '@hakemli/db';
import { CaretDownIcon, cn } from '@hakemli/ui';
import { ORG_COOKIE, orgPath } from '@/lib/paths';

const YEAR = 60 * 60 * 24 * 365;

/**
 * Which organization the console is showing. With several, it is the browser's own select: it works with a keyboard
 * and opens the phone's picker. Data of two organizations never mixes: switching loads the other one's console.
 */
export function OrgSwitcher({ orgs, current, collapsed = false }: { orgs: readonly Membership[]; current: Membership; collapsed?: boolean }) {
  const router = useRouter();
  const t = useTranslations('console.org');

  // Remember where the person works, so the front door opens it next time.
  useEffect(() => {
    document.cookie = `${ORG_COOKIE}=${encodeURIComponent(current.slug)}; path=/; max-age=${YEAR}; samesite=lax`;
  }, [current.slug]);

  const several = orgs.length > 1;
  return (
    // A row of the sidebar: the organization's initial, its name and, with several, a chevron. The browser's own select
    // lies invisibly over it, so a click, a key and the phone's picker all work.
    <div
      title={collapsed ? current.name : undefined}
      className={cn(
        'relative flex h-9 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-ink pointer-coarse:min-h-11',
        several && 'hover:bg-wash has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ink',
        collapsed ? 'w-9 shrink-0 px-0' : 'flex-1',
      )}
    >
      <span aria-hidden className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-xs font-semibold text-on-primary">
        {current.name.slice(0, 1).toUpperCase()}
      </span>
      {!collapsed && <span className="min-w-0 truncate">{current.name}</span>}
      {!collapsed && several && <CaretDownIcon aria-hidden weight="bold" className="ms-auto size-3.5 shrink-0 text-muted" />}
      {!several && collapsed && <span className="sr-only">{current.name}</span>}
      {several && (
        <select
          aria-label={t('label')}
          value={current.slug}
          onChange={(event) => router.push(orgPath(event.target.value))}
          className="absolute inset-0 size-full cursor-pointer appearance-none opacity-0"
        >
          {orgs.map((org) => (
            <option key={org.id} value={org.slug}>
              {org.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
