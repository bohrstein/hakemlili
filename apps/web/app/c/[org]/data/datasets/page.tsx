import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listConnections, listDatasets } from '@hakemli/db';
import { Datasets } from '@/components/datasets/Datasets';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('datasets');
  return { title: t('title') };
}

/** The datasets of an organization. Any member may look; editors and up create one. */
export default async function DatasetsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'data', 'datasets') });
  const supabase = await serverSupabase();
  const [datasets, connections] = await Promise.all([listDatasets(supabase, org.id), listConnections(supabase, org.id)]);
  return <Datasets org={org} initial={datasets} connections={connections.map(({ id, name, provider, bucket, prefix }) => ({ id, name, provider, bucket, prefix }))} />;
}
