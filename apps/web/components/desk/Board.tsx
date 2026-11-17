'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { boardCells, boardKey, countCells } from '@hakemli/core';
import { claimGroup, deskBoard, releaseGroup, type DeskBoard, type DeskGroup } from '@hakemli/db';
import { Brand, Button, Kbd, Progress, buttonClass, cn, useToast } from '@hakemli/ui';
import { deskPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { deskError } from './deskError';
import { groupName } from './groupName';
import { Strip } from './Strip';

const inField = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));

/** Who holds a group, as the board says it: "you" for the reviewer, the address for a colleague (internal studies only). */
function Holders({ group, shared }: { group: DeskGroup; shared: boolean }) {
  const t = useTranslations('deskBoard');
  if (group.holders.length === 0) return <span className="text-dim">{t('free')}</span>;
  return (
    <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
      {group.holders.map((holder) => (
        <span key={holder.email} className={cn('min-w-0 truncate', holder.me ? 'text-ink' : 'text-muted')} title={holder.email}>
          {holder.me ? t('you') : holder.email}
          {!shared && holder.done !== undefined ? <span className="ml-1 font-mono text-[0.75rem] text-dim tabular-nums">{holder.done}</span> : null}
        </span>
      ))}
    </span>
  );
}

/**
 * The board of a study (docs/product/studies.md, "Groups"): a strip of cells per group, who holds what, and the way
 * back to where the reviewer left off. In independent mode a strip shows only the reviewer's own answers; a colleague
 * appears by name and count, never by answer. In shared mode the strips show the live decisions. A study without
 * groups is a queue: the board is its progress and the way in.
 */
export function Board({ studyId, initial }: { studyId: string; initial: DeskBoard }) {
  const t = useTranslations('deskBoard');
  const router = useRouter();
  const toast = useToast();
  const queries = useQueryClient();
  // Others take and give back groups: the board is asked again now and then, and when the window comes back.
  // A run keeps the board it opened with; coming back here asks again at once, so the board never shows an older run.
  const board = useQuery({
    queryKey: ['desk-board', studyId],
    queryFn: () => deskBoard(browserSupabase(), studyId),
    initialData: initial,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
  }).data;
  const shared = board.study.responseMode === 'shared';
  const open = board.study.status === 'published';
  const rows = useMemo(() => board.groups.map((group) => ({ group, cells: boardCells(board.form, group.cells) })), [board]);
  const mineFirst = rows.findIndex((row) => row.group.mine && countCells(row.cells).open > 0);
  const [selected, setSelected] = useState(Math.max(mineFirst, 0));
  const listRef = useRef<HTMLOListElement>(null);

  const errorText = (error: unknown) => t(`errors.${deskError(error)}`);

  /** Whether the reviewer may go into a group: their own always; another only while the study hands out work and it has room. */
  const enterable = (group: DeskGroup) => group.mine || (open && (shared ? group.holders.length === 0 : group.holders.length < board.study.responsesPerTask));

  const openGroup = (number: number) => router.push(deskPath(studyId, 'g', String(number)));

  const carryOn = useMutation({
    mutationFn: () => claimGroup(browserSupabase(), studyId),
    onSuccess: (number) => (number === null ? toast.show({ title: t('noneFree') }) : openGroup(number)),
    onError: (error) => toast.show({ title: errorText(error), tone: 'bad' }),
  });

  const release = useMutation({
    mutationFn: (number: number) => releaseGroup(browserSupabase(), studyId, number),
    onSuccess: (_, number) => {
      toast.show({ title: t('released', { name: groupName(number) }) });
      void queries.invalidateQueries({ queryKey: ['desk-board', studyId] });
    },
    onError: (error) => toast.show({ title: errorText(error), tone: 'bad' }),
  });

  // The board's keys (core's boardKey): a letter opens its group, the arrows move, Enter opens the selected one.
  useEffect(() => {
    if (!board.study.grouped) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog:modal')) return;
      const action = boardKey(event, { typing: inField(event.target), groups: rows.length });
      if (!action || action.kind === 'escape') return;
      event.preventDefault();
      if (action.kind === 'move') setSelected((at) => Math.min(rows.length - 1, Math.max(0, at + action.delta)));
      else {
        const number = action.kind === 'open' ? action.group : rows[selected]?.group.number;
        const row = rows.find((candidate) => candidate.group.number === number);
        if (row && enterable(row.group)) openGroup(row.group.number);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const status = board.study.status === 'published' ? null : board.study.status;

  return (
    <main id="main" className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 px-4 py-6 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-4">
        <Link href="/" className="w-fit">
          <Brand className="text-sm" />
        </Link>
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{board.study.name}</h1>
          <p className="text-sm text-muted">
            {t(`mode.${board.study.responseMode}`)}
            {board.study.grouped ? ` · ${t('lead')}` : null}
          </p>
        </div>
        {status ? (
          <p role="status" className="rounded-lg border border-line-strong bg-surface px-4 py-3 text-sm text-ink">
            {t(`status.${status}`)}
          </p>
        ) : null}
      </header>

      {board.study.grouped ? (
        <section aria-labelledby="groups-title" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="groups-title" className="type-heading text-ink">
                {t('groups')}
              </h2>
              <p className="hidden text-[0.8125rem] text-muted sm:block">{t('keys')}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[0.8125rem] text-muted tabular-nums">{t('answered', { done: board.mine.done })}</span>
              <Button variant="primary" onClick={() => carryOn.mutate()} loading={carryOn.isPending} disabled={!open && mineFirst < 0}>
                {t('continue')}
              </Button>
            </div>
          </div>
          <ol ref={listRef} className="flex flex-col rounded-xl border border-line bg-surface">
            {rows.map(({ group, cells }, index) => {
              const counts = countCells(cells);
              const current = index === selected;
              const canEnter = enterable(group);
              return (
                <li
                  key={group.number}
                  data-row={index}
                  aria-current={current || undefined}
                  className={cn('relative grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 sm:grid-cols-[7.5rem_minmax(0,1fr)_14rem_9rem]', current && 'bg-fill')}
                  onMouseEnter={() => setSelected(index)}
                >
                  {/* The marker: the row the keyboard is on. */}
                  <span aria-hidden className={cn('absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-mark transition-opacity duration-100', current ? 'opacity-100' : 'opacity-0')} />
                  <span className="flex items-center gap-2">
                    {group.number <= 26 ? <Kbd>{groupName(group.number)}</Kbd> : null}
                    <span className="text-sm font-medium whitespace-nowrap text-ink">{t('group', { name: groupName(group.number) })}</span>
                  </span>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Strip cells={cells} label={t('strip', { decided: counts.decided, total: counts.total })} />
                    <span className="font-mono text-[0.75rem] text-dim tabular-nums">
                      {shared ? t('decided', { done: counts.decided, total: counts.total }) : t('doneByMe', { done: group.doneByMe, total: group.size })}
                    </span>
                  </div>
                  <div className="col-span-2 min-w-0 text-[0.8125rem] sm:col-span-1">
                    <Holders group={group} shared={shared} />
                  </div>
                  <div className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:justify-end">
                    {group.mine && open && counts.open > 0 ? (
                      <Button variant="ghost" size="sm" onClick={() => release.mutate(group.number)} disabled={release.isPending}>
                        {t('release')}
                      </Button>
                    ) : null}
                    {canEnter ? (
                      <Link href={deskPath(studyId, 'g', String(group.number))} className={buttonClass({ variant: group.mine ? 'secondary' : 'ghost', size: 'sm' })}>
                        {t('open')}
                      </Link>
                    ) : (
                      <span className="px-2 text-[0.8125rem] text-dim">{t('full')}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ) : (
        <section aria-labelledby="queue-title" className="flex max-w-[40rem] flex-col gap-4 rounded-xl border border-line bg-surface p-5">
          <h2 id="queue-title" className="type-heading text-ink">
            {t('queue.title')}
          </h2>
          <p className="text-sm text-muted">{t('queue.body')}</p>
          <div className="flex flex-col gap-2">
            <Progress value={board.mine.done} max={Math.max(board.mine.issued, 1)} label={t('progress')} />
            <span className="font-mono text-[0.8125rem] text-muted tabular-nums">{t('answered', { done: board.mine.done })}</span>
          </div>
          {board.study.status !== 'closed' ? (
            <Link href={deskPath(studyId, 'q')} className={buttonClass({ variant: 'primary' }, 'w-fit')}>
              {board.mine.issued > 0 ? t('queue.continue') : t('queue.start')}
            </Link>
          ) : null}
        </section>
      )}
    </main>
  );
}
