import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listConnections } from '@hakemli/db';
import { Connections } from '@/components/connections/Connections';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('connections');
  return { title: t('title') };
}

/** The buckets an organization connected. Any member may look. */
export default async function ConnectionsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'data', 'connections') });
  const connections = await listConnections(await serverSupabase(), org.id);
  return <Connections org={org} initial={connections} />;
}
