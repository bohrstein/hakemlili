import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { hasRole } from '@hakemli/core';
import { DbError, getPanel } from '@hakemli/db';
import { PanelDetail } from '@/components/panels/PanelDetail';
import { appOrigin } from '@/lib/origin';
import { orgPath, reviewerPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { STUDY_ID } from '@/lib/studyId';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('panels');
  return { title: t('title') };
}

/** One panel: its people by code and its codes (D-046). A panel of another organization is not found. */
export default async function PanelPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { org } = await requireOrg(slug, { min: 'viewer', next: orgPath(slug, 'panel', id) });
  if (!STUDY_ID.test(id)) notFound();
  const panel = await getPanel(await serverSupabase(), id).catch((error: unknown) => {
    if (error instanceof DbError && error.code === 'forbidden') return null;
    throw error;
  });
  if (!panel || panel.orgId !== org.id) notFound();
  return <PanelDetail org={org} panel={panel} edits={hasRole(org.role, 'editor')} joinBase={`${await appOrigin()}${reviewerPath('katil')}`} />;
}
