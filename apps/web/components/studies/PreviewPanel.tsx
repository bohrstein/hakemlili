'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import type { FormDefinition } from '@hakemli/core';
import type { DatasetField, StudyPreview } from '@hakemli/db';
import { Desk } from '@hakemli/forms';
import { Button, Kbd, Skeleton } from '@hakemli/ui';
import { useDeskLabels } from '@/lib/useDeskLabels';
import { previewTasks } from '@/lib/studyPreview';
import { useStable } from './useStable';

// A key's name, the same in every language.
const ESCAPE_KEY = 'Esc';

/**
 * The desk as a reviewer would see it, on the first tasks the study would make of the company's own items, writing
 * nothing (docs/product/surfaces.md, "Preview"). It follows the form as it is edited. Inside the page it listens to the
 * keyboard only while it has the focus, so the page's fields and keys keep working; full screen it has the whole window,
 * and Escape brings the page back.
 */
export function PreviewPanel({
  form,
  preview,
  loading,
  failed,
  fields,
  connectionId,
  viewer,
  full,
  onFull,
  fullKey,
  inline = true,
}: {
  form: FormDefinition | null;
  preview: StudyPreview | undefined;
  loading: boolean;
  failed: boolean;
  fields: readonly DatasetField[];
  connectionId: string | null;
  viewer: string;
  full: boolean;
  onFull: (open: boolean) => void;
  /** The key that opens the full screen, shown on its button; the page binds it. */
  fullKey?: string;
  /** False: only the full screen, opened from elsewhere on the page. */
  inline?: boolean;
}) {
  const t = useTranslations('studies.preview');
  const labels = useDeskLabels();
  const [active, setActive] = useState(false);
  const opener = useRef<Element | null>(null);
  const overlay = useRef<HTMLDivElement>(null);

  const built = useMemo(
    () => (form && preview?.ok && connectionId ? previewTasks(preview.tasks, { form, fields, connectionId, viewer }) : null),
    [form, preview, fields, connectionId, viewer],
  );
  const tasks = useStable(built);

  // Full screen: the page under it does not scroll, and the focus goes back where it was on the way out.
  useEffect(() => {
    if (!full) return;
    opener.current = document.activeElement;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    // The focus goes to the screen itself, not to its close button: the desk's keys answer, Escape leaves.
    overlay.current?.focus();
    return () => {
      root.style.overflow = before;
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [full]);

  const message = !form
    ? t('needsForm')
    : failed
      ? t('failed')
      : preview && !preview.ok
        ? t('noData')
        : tasks && tasks.length === 0
          ? t('noTasks')
          : null;

  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setActive(false);
  };

  return (
    <>
      {inline && (
        <div className="flex flex-col gap-3">
          {message ? (
            <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-muted">{message}</p>
          ) : !tasks || !form || loading ? (
            <Skeleton className="h-40 w-full rounded-lg lg:h-[30rem]" />
          ) : (
            <>
              {/* A phone gets the desk full screen only: one task is one screen. */}
              <div
                tabIndex={0}
                role="group"
                aria-label={t('label')}
                onFocus={() => setActive(true)}
                onBlur={leave}
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget || !(event.target as Element).closest('button, input, textarea, select, a, video, audio')) event.currentTarget.focus();
                }}
                className="hidden h-[30rem] overflow-hidden rounded-lg border border-line focus-visible:outline-offset-2 lg:block"
              >
                {!full && <Desk form={form} tasks={tasks} labels={labels} mode="preview" keyboard={active} />}
              </div>
              {/* No standing hint under the desk (the user's call, 2026-11-28); only while it holds the keyboard, how to leave. */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[0.8125rem] text-muted">{active && <span className="hidden lg:inline">{t('listening')}</span>}</p>
                <Button size="sm" kbd={fullKey} onClick={() => onFull(true)}>
                  {t('fullScreen')}
                </Button>
              </div>
            </>
          )}
        </div>
      )}

      {full && (
        <div ref={overlay} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t('label')} data-theme="dark" data-skin="room" className="fixed inset-0 z-40 flex flex-col bg-canvas text-ink focus-visible:outline-none">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-2">
            <span className="text-[0.8125rem] font-medium text-ink">{t('label')}</span>
            <button
              type="button"
              aria-keyshortcuts="Escape"
              onClick={() => onFull(false)}
              className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-[0.8125rem] text-muted hover:bg-fill hover:text-ink"
            >
              {t('close')}
              <Kbd>{ESCAPE_KEY}</Kbd>
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {message ? (
              <p className="p-8 text-center text-sm text-muted">{message}</p>
            ) : tasks && form ? (
              <Desk form={form} tasks={tasks} labels={labels} mode="preview" onExit={() => onFull(false)} />
            ) : (
              <Skeleton className="m-6 h-[60dvh]" />
            )}
          </div>
        </div>
      )}
    </>
  );
}
