'use client';

import { useTranslations } from 'next-intl';
import { SectionNav } from '@/components/console/SectionNav';
import { orgPath } from '@/lib/paths';

const PAGES = ['datasets', 'connections'] as const;

/** The pages of Data: datasets and the connections they read from. */
export function DataNav({ slug }: { slug: string }) {
  const t = useTranslations('dataNav');
  return <SectionNav label={t('label')} links={PAGES.map((page) => ({ href: orgPath(slug, 'data', page), label: t(page) }))} />;
}
