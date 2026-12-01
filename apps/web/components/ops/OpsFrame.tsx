'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import { BrandMark, cn } from '@hakemli/ui';
import { Shell } from '@/components/shell/Shell';
import { opsNav, type OpsNavId } from '@/lib/nav';
import { opsPath } from '@/lib/paths';
import type { SidebarState } from '@/lib/sidebar';

/**
 * The frame of our own staff's screens (P1B-04): the same shell as the console (D-051) with two places, the quality
 * queue and the panel requests, and the way back to the app.
 */
export function OpsFrame({ email, sidebar, children }: { email: string | null; sidebar: SidebarState; children: ReactNode }) {
  const t = useTranslations('ops.frame');
  const nav = useMemo(() => opsNav(), []);
  const labels: Record<OpsNavId, string> = { quality: t('quality'), panels: t('panels') };
  return (
    <div data-skin="console">
      <Shell
        nav={nav}
        labels={labels}
        root={t('team')}
        header={(collapsed) => (
          <Link
            href={opsPath('kalite')}
            title={collapsed ? t('team') : undefined}
            className={cn('flex h-9 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-ink hover:bg-wash pointer-coarse:min-h-11', collapsed ? 'w-9 shrink-0 px-0' : 'flex-1')}
          >
            <BrandMark className="mx-0.5 h-4" />
            <span className={collapsed ? 'sr-only' : 'truncate'}>{t('team')}</span>
          </Link>
        )}
        switchTo={{ href: '/', label: t('leave'), icon: 'switch' }}
        email={email}
        skip={t('skip')}
        navLabel={t('label')}
        initial={sidebar}
      >
        {children}
      </Shell>
    </div>
  );
}
