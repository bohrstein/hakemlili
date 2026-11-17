import { notFound } from 'next/navigation';
import { Run } from '@/components/desk/Run';
import { deskPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';
import { STUDY_ID } from '@/lib/studyId';

/** The queue of a study without groups: the desk on the tasks the database hands out, a batch at a time. */
export default async function QueuePage({ params }: { params: Promise<{ study: string }> }) {
  const { study } = await params;
  await requireUser(deskPath(study, 'q'));
  if (!STUDY_ID.test(study)) notFound();
  return <Run studyId={study} group={null} />;
}
