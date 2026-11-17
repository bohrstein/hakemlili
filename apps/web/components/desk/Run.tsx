'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';
import { claimGroup, deskBoard, deskQueue, submitAnswers, undoAnswer, type DeskBoard, type DeskQueueTask } from '@hakemli/db';
import { Desk, type Submission } from '@hakemli/forms';
import { Brand, Button, Kbd, Skeleton, buttonClass, useToast } from '@hakemli/ui';
import { queueTasks } from '@/lib/deskTasks';
import { deskPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useDeskLabels } from '@/lib/useDeskLabels';
import { deskError } from './deskError';
import { groupName } from './groupName';

/** A queue page of the database's largest. */
const PAGE = 50;
/** How many new tasks a study without groups hands out at a time. */
const BATCH = 20;

/** Every task of a group the reviewer holds, a page at a time, in the group's order. */
async function wholeGroup(studyId: string, group: number): Promise<DeskQueueTask[]> {
  const all: DeskQueueTask[] = [];
  for (let after = 0; ; ) {
    const page = await deskQueue(browserSupabase(), studyId, { group, after, limit: PAGE });
    all.push(...page);
    if (page.length < PAGE) return all;
    after = page[page.length - 1]?.position ?? after;
  }
}

/**
 * The desk at work (docs/product/studies.md, "Groups", "Response mode"): a group run (`group`), or the queue of a study
 * without groups (`group` null). The reviewer's group is taken (or continued) first while the study hands out work;
 * the desk opens on the first task without an answer and every answer goes to the database as it is given. A refused
 * write is said, and the queue is read again so the screen shows what the database holds.
 */
export function Run({ studyId, group }: { studyId: string; group: number | null }) {
  const t = useTranslations('deskBoard');
  const labels = useDeskLabels();
  const router = useRouter();
  const toast = useToast();
  const queries = useQueryClient();
  const [after, setAfter] = useState(0);
  const boardPath = deskPath(studyId);

  const board = useQuery({ queryKey: ['desk-board', studyId], queryFn: () => deskBoard(browserSupabase(), studyId), staleTime: Infinity });
  const status = board.data?.study.status;
  const queueKey = useMemo(() => ['desk-queue', studyId, group, after], [studyId, group, after]);
  const queue = useQuery({
    queryKey: queueKey,
    enabled: status !== undefined,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      if (group === null) return deskQueue(browserSupabase(), studyId, { after, limit: BATCH });
      // Taking is idempotent for a group the reviewer holds; a paused study hands out nothing, so the group is read as it is.
      if (status === 'published') await claimGroup(browserSupabase(), studyId, group);
      return wholeGroup(studyId, group);
    },
  });

  const shown = useMemo(() => (board.data && queue.data ? queueTasks(queue.data, { form: board.data.form, fields: board.data.fields }) : null), [board.data, queue.data]);
  const ids = useMemo(() => new Set(shown?.tasks.map((task) => task.id)), [shown]);

  const errorText = useCallback(
    (error: unknown) => t(`errors.${deskError(error)}`),
    [t],
  );
  const resync = useCallback(() => void queries.invalidateQueries({ queryKey: queueKey }), [queries, queueKey]);

  const onSubmit = useCallback(
    (submission: Submission) => {
      if (!ids.has(submission.taskId)) return;
      // What the browser measured goes along as a report; the database measures the time it keeps.
      submitAnswers(browserSupabase(), submission.taskId, submission.answers, { durationMs: submission.durationMs, presented: submission.presented }).catch((error: unknown) => {
        toast.show({ title: t('run.saveFailed'), description: errorText(error), tone: 'bad' });
        resync();
      });
    },
    [ids, toast, t, errorText, resync],
  );
  const onUndo = useCallback(
    (taskId: string) => {
      undoAnswer(browserSupabase(), taskId).catch((error: unknown) => {
        toast.show({ title: t('run.undoFailed'), description: errorText(error), tone: 'bad' });
        resync();
      });
    },
    [toast, t, errorText, resync],
  );
  const toBoard = useCallback(() => router.push(boardPath), [router, boardPath]);

  const nextGroup = async () => {
    try {
      const number = await claimGroup(browserSupabase(), studyId);
      if (number === null || number === group) {
        toast.show({ title: t('noneFree') });
        toBoard();
      } else router.push(deskPath(studyId, 'g', String(number)));
    } catch (error) {
      toast.show({ title: errorText(error), tone: 'bad' });
    }
  };
  const nextBatch = () => {
    const last = queue.data?.[queue.data.length - 1]?.seq;
    if (last !== undefined) setAfter(last);
    else void queue.refetch();
  };

  const title = group === null ? t('queue.title') : t('group', { name: groupName(group) });
  const refusal = board.error ?? queue.error;

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
        <Link href="/" className="shrink-0">
          <Brand className="text-sm" />
        </Link>
        <span className="min-w-0 truncate text-sm text-muted">{board.data?.study.name}</span>
        <span className="text-sm font-medium whitespace-nowrap text-ink">{title}</span>
        <Link href={boardPath} className={buttonClass({ variant: 'ghost', size: 'sm' }, 'ml-auto gap-2')}>
          {t('run.board')} <Kbd>G</Kbd>
        </Link>
      </header>
      <main id="main" className="min-h-0 flex-1">
        {refusal ? (
          <Refusal error={refusal} closed={status === 'closed'} boardPath={boardPath} />
        ) : !board.data || !shown ? (
          <div className="flex h-full flex-col gap-4 p-6" aria-busy aria-label={t('run.loading')}>
            <Skeleton className="h-8 w-48" />
            <Skeleton className="min-h-0 flex-1" />
          </div>
        ) : shown.tasks.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="type-heading text-ink">{board.data.study.status === 'closed' ? t('run.closed') : t('run.empty')}</p>
            <Link href={boardPath} className={buttonClass({ variant: 'secondary' })}>
              {t('run.board')}
            </Link>
          </div>
        ) : (
          <Desk
            form={board.data.form}
            tasks={shown.tasks}
            initial={shown.initial}
            labels={labels}
            mode="live"
            onSubmit={onSubmit}
            onUndo={onUndo}
            onBoard={toBoard}
            onExit={toBoard}
            doneActions={<DoneActions grouped={group !== null} board={board.data} onNextGroup={nextGroup} onNextBatch={nextBatch} boardPath={boardPath} />}
          />
        )}
      </main>
    </div>
  );
}

function DoneActions({ grouped, board, onNextGroup, onNextBatch, boardPath }: { grouped: boolean; board: DeskBoard; onNextGroup: () => void; onNextBatch: () => void; boardPath: string }) {
  const t = useTranslations('deskBoard');
  const open = board.study.status === 'published';
  return (
    <>
      {open ? (
        <Button variant="primary" onClick={grouped ? onNextGroup : onNextBatch}>
          {grouped ? t('run.next') : t('run.more')}
        </Button>
      ) : null}
      <Link href={boardPath} className={buttonClass({ variant: 'secondary' })}>
        {t('run.board')}
      </Link>
    </>
  );
}

/** Why the desk cannot open: the group is someone else's or full, the study closed, or no such group. */
function Refusal({ error, closed, boardPath }: { error: unknown; closed: boolean; boardPath: string }) {
  const t = useTranslations('deskBoard');
  const code = deskError(error);
  const text = code === 'in_use' ? (closed ? t('run.closed') : t('run.taken')) : code === 'not_found' ? t('run.notFound') : t(`errors.${code}`);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p role="alert" className="type-heading max-w-[36ch] text-ink">
        {text}
      </p>
      <Link href={boardPath} className={buttonClass({ variant: 'secondary' })}>
        {t('run.board')}
      </Link>
    </div>
  );
}
