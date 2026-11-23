import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { hasRole } from '@hakemli/core';
import { listPanels } from '@hakemli/db';
import { Panels } from '@/components/panels/Panels';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panels');
  return { title: t('title') };
}

/** The organization's panels (D-046). Any member sees them; editors and up make them. */
export default async function PanelsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { min: 'viewer', next: orgPath(slug, 'panel') });
  const panels = await listPanels(await serverSupabase(), org.id);
  return <Panels org={org} panels={panels} edits={hasRole(org.role, 'editor')} />;
}
