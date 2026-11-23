'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import type { Membership } from '@hakemli/db';
import { CaretDownIcon } from '@hakemli/ui';
import { ORG_COOKIE, orgPath } from '@/lib/paths';

const YEAR = 60 * 60 * 24 * 365;

/**
 * Which organization the console is showing. With several, it is the browser's own select: it works with a keyboard
 * and opens the phone's picker. Data of two organizations never mixes: switching loads the other one's console.
 */
export function OrgSwitcher({ orgs, current }: { orgs: readonly Membership[]; current: Membership }) {
  const router = useRouter();
  const t = useTranslations('console.org');

  // Remember where the person works, so the front door opens it next time.
  useEffect(() => {
    document.cookie = `${ORG_COOKIE}=${encodeURIComponent(current.slug)}; path=/; max-age=${YEAR}; samesite=lax`;
  }, [current.slug]);

  if (orgs.length < 2) return <span className="truncate text-sm text-muted">{current.name}</span>;

  return (
    <span className="relative block min-w-0">
      <select
        aria-label={t('label')}
        value={current.slug}
        onChange={(event) => router.push(orgPath(event.target.value))}
        className="h-9 max-w-[14rem] appearance-none truncate rounded-lg border border-line bg-surface pr-8 pl-3 text-sm text-ink transition-colors duration-100 hover:border-line-strong"
      >
        {orgs.map((org) => (
          <option key={org.id} value={org.slug}>
            {org.name}
          </option>
        ))}
      </select>
      <CaretDownIcon aria-hidden weight="bold" className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted" />
    </span>
  );
}
