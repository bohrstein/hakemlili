'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { isValidStorageKey, mediaKind, mediaPath } from '@hakemli/core';
import { Button, Field, Input } from '@hakemli/ui';

/**
 * Shows one file of a connection through the media route. The page never holds a link of its own: `/api/media` asks
 * the database whether this person may read the key and redirects to a short-lived link, and the browser fetches the
 * file from the customer's bucket. That is also why the image is a plain `<img>`: Next's image optimiser would fetch
 * the file through our server (AGENTS.md, hard rule 3).
 */
export function MediaPreview({ connectionId, prefix }: { connectionId: string; prefix: string }) {
  const t = useTranslations('connections.detail.preview');
  const [draft, setDraft] = useState(`${prefix}/`);
  const [shown, setShown] = useState<string | null>(null);
  const [problem, setProblem] = useState<'outside' | 'failed' | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const key = draft.trim();
    if (!isValidStorageKey(key) || !key.startsWith(`${prefix}/`) || key.length === prefix.length + 1) {
      setProblem('outside');
      return;
    }
    setProblem(null);
    setShown(key);
  }

  const src = shown ? mediaPath({ kind: 'connection', id: connectionId }, shown) : null;
  const kind = shown ? mediaKind(shown) : null;
  const name = shown ? shown.slice(shown.lastIndexOf('/') + 1) : '';
  const failed = () => setProblem('failed');

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 className="type-heading text-ink">{t('title')}</h2>
        <p className="text-sm text-muted">{t('lead')}</p>
      </div>
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label={t('key')} className="min-w-0 flex-1" error={problem === 'outside' ? t('outside') : undefined}>
          <Input value={draft} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => setDraft(event.target.value)} className="font-mono" />
        </Field>
        <Button type="submit" className="sm:mb-px">
          {t('show')}
        </Button>
      </form>
      {problem === 'failed' && (
        <p role="alert" className="text-[0.8125rem] text-bad">
          {t('failed')}
        </p>
      )}
      {src && problem !== 'failed' && (
        <div className="overflow-hidden rounded-xl border border-line bg-fill/60">
          {kind === 'image' && (
            // eslint-disable-next-line @next/next/no-img-element -- customer media must not pass through the image optimiser
            <img key={src} src={src} alt={name} onError={failed} className="mx-auto max-h-[28rem] w-auto object-contain" />
          )}
          {kind === 'video' && <video key={src} src={src} controls preload="metadata" onError={failed} className="mx-auto max-h-[28rem] w-full bg-canvas" />}
          {kind === 'audio' && <audio key={src} src={src} controls preload="metadata" onError={failed} className="w-full p-4" />}
          {(kind === 'text' || kind === 'other') && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <span className="text-muted">{t('unsupported')}</span>
              <a href={src} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-4">
                {t('open')}
              </a>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
