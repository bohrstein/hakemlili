import { notFound } from 'next/navigation';
import { isGroupNumber } from '@hakemli/core';
import { Run } from '@/components/desk/Run';
import { deskPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';
import { STUDY_ID } from '@/lib/studyId';

/** A group run: the desk on one group's tasks. Taking the group, and whether the person may, is the database's to say. */
export default async function GroupPage({ params }: { params: Promise<{ study: string; n: string }> }) {
  const { study, n } = await params;
  await requireUser(deskPath(study, 'g', n));
  if (!STUDY_ID.test(study) || !isGroupNumber(n)) notFound();
  return <Run studyId={study} group={Number(n)} />;
}
