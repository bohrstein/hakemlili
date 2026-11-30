import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getStudy, studySpend } from '@hakemli/db';
import { StudyDetails } from '@/components/studies/StudyDetails';
import { StudyFrame } from '@/components/studies/StudyFrame';
import { appOrigin } from '@/lib/origin';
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
 * What a published study is: its figures, its questions, its JSON definition, and what a panel study pays (D-046). A
 * draft is the study's own page; a study of another organization is a page that does not exist.
 */
export default async function StudyDetailsPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { me, org } = await requireOrg(slug, { next: orgPath(slug, 'studies', id, 'details') });
  const study = await load(id);
  if (!study || study.orgId !== org.id) notFound();
  if (study.status === 'draft') redirect(orgPath(slug, 'studies', id));
  // What a panel study pays and has spent (D-046); a study that pays nothing shows no money.
  const spend = await studySpend(await serverSupabase(), study.id);
  return (
    <StudyFrame key={study.id} org={org} viewer={me.userId} initial={study} origin={await appOrigin()} current="details">
      <StudyDetails initial={study} spend={spend.rewardMinor === null ? null : spend} />
    </StudyFrame>
  );
}
