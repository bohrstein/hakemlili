import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { DbError, deskBoard } from '@hakemli/db';
import { Board } from '@/components/desk/Board';
import { deskPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';
import { STUDY_ID } from '@/lib/studyId';
import { serverSupabase } from '@/lib/supabase/server';

/** The board, or null for a study the person may not take (or that does not exist): the same answer for both. */
const load = cache(async (study: string) => {
  if (!STUDY_ID.test(study)) return null;
  try {
    return await deskBoard(await serverSupabase(), study);
  } catch (error) {
    if (error instanceof DbError && error.code === 'forbidden') return null;
    throw error;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ study: string }> }): Promise<Metadata> {
  const board = await load((await params).study).catch(() => null);
  return board ? { title: board.study.name } : {};
}

/** A study's board: its groups and the way back to where the reviewer left off, or the way into its queue. */
export default async function BoardPage({ params }: { params: Promise<{ study: string }> }) {
  const { study } = await params;
  await requireUser(deskPath(study));
  const board = await load(study);
  if (!board) notFound();
  return <Board studyId={study} initial={board} />;
}
