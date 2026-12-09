'use client';

import { useTranslations } from 'next-intl';
import { Suspense, useMemo, type ReactNode } from 'react';
import { hasRole } from '@hakemli/core';
import type { Membership } from '@hakemli/db';
import { Shell } from '@/components/shell/Shell';
import { consoleNav, type ConsoleNavId } from '@/lib/nav';
import { reviewerPath } from '@/lib/paths';
import type { SidebarState } from '@/lib/sidebar';
import { OrgSwitcher } from './OrgSwitcher';
import { ConsoleTutorial } from './Tutorial';

/**
 * The frame of every console page: the sidebar with the organization, the sections, Data and Settings as groups, the
 * switch to the reviewer app and the person; a top bar with where you are; and the page (D-051). The shell is shared
 * with staff ops; this file gives it the console's rows and words.
 */
export function ConsoleFrame({ org, orgs, email, sidebar, tutorialSeen, children }: { org: Membership; orgs: readonly Membership[]; email: string | null; sidebar: SidebarState; tutorialSeen: boolean; children: ReactNode }) {
  const t = useTranslations('console');
  const managesKeys = hasRole(org.role, 'admin');
  const nav = useMemo(() => consoleNav(org.slug, { managesKeys }), [org.slug, managesKeys]);
  const labels: Record<ConsoleNavId, string> = {
    studies: t('nav.studies'),
    reports: t('nav.reports'),
    panel: t('nav.panel'),
    data: t('nav.data'),
    datasets: t('nav.datasets'),
    connections: t('nav.connections'),
    settings: t('nav.settings'),
    members: t('nav.members'),
    keys: t('nav.keys'),
  };
  return (
    <div data-skin="console">
      <Shell
        nav={nav}
        labels={labels}
        root={org.name}
        header={(collapsed) => <OrgSwitcher orgs={orgs} current={org} collapsed={collapsed} />}
        switchTo={{ href: reviewerPath(), label: t('user.toReviewer'), icon: 'switch' }}
        email={email}
        skip={t('skip')}
        navLabel={t('nav.label')}
        initial={sidebar}
      >
        {children}
      </Shell>
      {!tutorialSeen && (
        <Suspense fallback={null}>
          <ConsoleTutorial orgSlug={org.slug} />
        </Suspense>
      )}
    </div>
  );
}
