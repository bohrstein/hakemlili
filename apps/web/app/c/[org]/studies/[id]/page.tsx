import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasRole } from '@hakemli/core';
import { getStudy, listDatasets, listPanels, studySpend } from '@hakemli/db';
import { StudyEditor } from '@/components/studies/StudyEditor';
import { appOrigin } from '@/lib/origin';
import { StudyOverview } from '@/components/studies/StudyOverview';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { STUDY_ID } from '@/lib/studyId';
import { serverSupabase } from '@/lib/supabase/server';

async function load(id: string) {
  return STUDY_ID.test(id) ? getStudy(await serverSupabase(), id) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const study = await load((await params).id).catch(() => null);
  return study ? { title: study.name } : {};
}

/**
 * One study. A draft opens in the editor for editors and up; a published study, or any study for a viewer, shows what
 * it is and what can still be done with it. A study of another organization is a page that does not exist.
 */
export default async function StudyPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { me, org } = await requireOrg(slug, { next: orgPath(slug, 'studies', id) });
  const study = await load(id);
  if (!study || study.orgId !== org.id) notFound();
  if (study.status === 'draft' && hasRole(org.role, 'editor')) {
    const supabase = await serverSupabase();
    const [datasets, panels] = await Promise.all([listDatasets(supabase, org.id), listPanels(supabase, org.id)]);
    return <StudyEditor key={study.id} org={org} viewer={me.userId} datasets={datasets} panels={panels} study={study} initialSpec={study.spec} />;
  }
  // What a panel study pays and has spent (D-046); a study that pays nothing shows no money.
  const spend = await studySpend(await serverSupabase(), study.id);
  return <StudyOverview key={study.id} org={org} viewer={me.userId} initial={study} spend={spend.rewardMinor === null ? null : spend} origin={await appOrigin()} />;
}
