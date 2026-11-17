'use client';

import { useTranslations } from 'next-intl';
import { SectionNav } from '@/components/console/SectionNav';
import { orgPath } from '@/lib/paths';

/** The pages of Settings. Keys are an owner's and an admin's to manage, so only they see the page (D-044). */
export function SettingsNav({ slug, managesKeys }: { slug: string; managesKeys: boolean }) {
  const t = useTranslations('settingsNav');
  const pages = managesKeys ? (['members', 'keys'] as const) : (['members'] as const);
  return <SectionNav label={t('label')} links={pages.map((page) => ({ href: orgPath(slug, 'settings', page), label: t(page) }))} />;
}
