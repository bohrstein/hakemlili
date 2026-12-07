import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { hasRole } from '@hakemli/core';
import { listConnections, listReports } from '@hakemli/db';
import { Reports } from '@/components/reports/Reports';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reports');
  return { title: t('title') };
}

/** An organization's uploaded reports and their share links. Any member may look; editors and up upload and share. */
export default async function ReportsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'reports') });
  const supabase = await serverSupabase();
  const [reports, connections] = await Promise.all([listReports(supabase, org.id), hasRole(org.role, 'editor') ? listConnections(supabase, org.id) : Promise.resolve([])]);
  const shareOrigin = process.env.HAKEMLI_SHARE_ORIGIN ?? '';
  return <Reports org={org} initial={reports} connections={connections} shareOrigin={shareOrigin} />;
}
