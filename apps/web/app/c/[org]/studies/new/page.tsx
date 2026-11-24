import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { getStudy, listDatasets, listPanels } from '@hakemli/db';
import { StudyEditor } from '@/components/studies/StudyEditor';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';
import { STUDY_ID } from '@/lib/studyId';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('studies.editor');
  return { title: t('titleNew') };
}

/**
 * A new study: data, form and audience on one page (docs/design/direction.md, "Console: new study"). Editors and up.
 * `?from=<study>` starts from a copy of another study's spec: that is "duplicate".
 */
export default async function NewStudyPage({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ from?: string }> }) {
  const { org: slug } = await params;
  const { from } = await searchParams;
  const { me, org } = await requireOrg(slug, { min: 'editor', next: orgPath(slug, 'studies', 'new') });
  const supabase = await serverSupabase();
  const [datasets, panels, source] = await Promise.all([listDatasets(supabase, org.id), listPanels(supabase, org.id), from && STUDY_ID.test(from) ? getStudy(supabase, from) : Promise.resolve(null)]);
  if (from && (!source || source.orgId !== org.id)) notFound();
  const t = await getTranslations('studies.editor');
  const spec = source ? { ...source.spec, name: t('copyName', { name: source.name }).slice(0, 120) } : null;
  return <StudyEditor key={from ?? 'new'} org={org} viewer={me.userId} datasets={datasets} panels={panels} study={null} initialSpec={spec} />;
}
