import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listDatasets, listStudies } from '@hakemli/db';
import { Studies } from '@/components/studies/Studies';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('studies');
  return { title: t('title') };
}

/** The studies of an organization, newest first. Any member may look; editors and up start one. */
export default async function StudiesPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'studies') });
  const supabase = await serverSupabase();
  const [studies, datasets] = await Promise.all([listStudies(supabase, org.id), listDatasets(supabase, org.id)]);
  return <Studies org={org} initial={studies} hasData={datasets.some((dataset) => dataset.itemCount > 0)} />;
}
