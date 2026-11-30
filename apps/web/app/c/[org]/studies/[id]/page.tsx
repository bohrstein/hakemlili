import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { hasRole } from '@hakemli/core';
import { getStudy, listDatasets, listPanels } from '@hakemli/db';
import { Results } from '@/components/results/Results';
import { StudyDetails } from '@/components/studies/StudyDetails';
import { StudyEditor } from '@/components/studies/StudyEditor';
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
 * One study. A draft opens in the editor for editors and up, and as its definition for anyone else; a published study
 * opens on its results (docs/product/insights.md, "The page"), its definition one tab away. A study of another
 * organization is a page that does not exist.
 */
export default async function StudyPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { me, org } = await requireOrg(slug, { next: orgPath(slug, 'studies', id) });
  const study = await load(id);
  if (!study || study.orgId !== org.id) notFound();
  const supabase = await serverSupabase();
  if (study.status === 'draft' && hasRole(org.role, 'editor')) {
    const [datasets, panels] = await Promise.all([listDatasets(supabase, org.id), listPanels(supabase, org.id)]);
    return <StudyEditor key={study.id} org={org} viewer={me.userId} datasets={datasets} panels={panels} study={study} initialSpec={study.spec} />;
  }
  const origin = await appOrigin();
  if (study.status === 'draft') {
    return (
      <StudyFrame key={study.id} org={org} viewer={me.userId} initial={study} origin={origin} current="details">
        <StudyDetails initial={study} />
      </StudyFrame>
    );
  }
  return (
    <StudyFrame key={study.id} org={org} viewer={me.userId} initial={study} origin={origin} current="results">
      <Results org={org} study={study} />
    </StudyFrame>
  );
}
