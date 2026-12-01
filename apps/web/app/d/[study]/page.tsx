import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { DbError, deskBoard } from '@hakemli/db';
import { Board } from '@/components/desk/Board';
import { REVIEWER_SIGN_IN, deskPath } from '@/lib/paths';
import { currentReviewer, requireUser } from '@/lib/session';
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
  // Someone who answered through a public link without an account may keep their answers by taking an address (D-046).
  const me = await currentReviewer().catch(() => null);
  const t = await getTranslations('publicTest');
  return (
    <>
      {me?.anonymous && (
        <div data-theme="dark" data-skin="room" className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 pt-6 sm:px-8">
          <p className="text-sm text-ink">{t('keepTitle')}</p>
          <p className="text-[0.8125rem] text-muted">
            {t.rich('keepBody', { link: (chunks) => <Link href={REVIEWER_SIGN_IN} className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">{chunks}</Link> })}
          </p>
        </div>
      )}
      <Board studyId={study} initial={board} />
    </>
  );
}
