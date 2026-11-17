import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getStudy } from '@hakemli/db';
import { Results } from '@/components/results/Results';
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
 * A study's results, for every member (docs/product/insights.md, "The page"). A draft has none yet and goes back to the
 * study; a study of another organization is a page that does not exist.
 */
export default async function ResultsPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'studies', id, 'results') });
  const study = await load(id);
  if (!study || study.orgId !== org.id) notFound();
  if (study.status === 'draft') redirect(orgPath(slug, 'studies', id));
  return <Results key={study.id} org={org} study={study} />;
}
