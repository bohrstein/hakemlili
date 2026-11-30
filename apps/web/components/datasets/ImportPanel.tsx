'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isValidStorageKey } from '@hakemli/core';
import { failImport, type ImportCounts } from '@hakemli/db';
import { Button, Field, FileInput, InfoPopover, Input, Progress, Segmented } from '@hakemli/ui';
import { importFile, importFromBucket, type ImportProblem, type ImportProgress } from '@/lib/importClient';
import { browserSupabase } from '@/lib/supabase/browser';
import { ImportFigures } from './ImportFigures';
import { ProblemsDialog } from './ProblemsDialog';

type Source = 'upload' | 'bucket';
const LABEL_LENGTH = 80;
const MANIFEST_TYPES = '.jsonl,.ndjson,.json,.txt,application/jsonl,application/x-ndjson,application/json,text/plain';

/** A file's name without its extension, as a first label. */
const stem = (name: string) => name.replace(/^.*\//, '').replace(/\.[^.]+$/, '').slice(0, LABEL_LENGTH);

/**
 * Starts an import and follows it to its end. A file on this computer is read by this tab; a manifest in the bucket is
 * read by our server, one step per request. Either way the numbers move after every thousand lines, and the import can
 * be stopped between steps.
 */
export function ImportPanel({ datasetId, prefix, onFinished }: { datasetId: string; prefix: string; onFinished: () => void }) {
  const t = useTranslations('datasets.import');
  const tCommon = useTranslations('common');
  const tCounts = useTranslations('datasets.counts');
  const tImports = useTranslations('datasets.imports');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const [source, setSource] = useState<Source>('upload');
  const [label, setLabel] = useState('');
  const [file, setFile] = useState<File | null>(null);
  // A new picker after each import: the browser's input would otherwise keep the old file and not report it again.
  const [picker, setPicker] = useState(0);
  const [path, setPath] = useState('');
  const [shape, setShape] = useState<'noFile' | 'noLabel' | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ importId: string; label: string; counts: ImportCounts } | null>(null);
  const [problem, setProblem] = useState<ImportProblem | null>(null);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const stopper = useRef<AbortController | null>(null);

  // A file import lives in this tab: leaving the page stops it, so ask first.
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = label.trim();
    if (source === 'upload' && !file) return setShape('noFile');
    if (name.length === 0 || name.length > LABEL_LENGTH) return setShape('noLabel');
    setShape(null);
    // The server checks the path again; asking it about one that cannot be right only costs a round trip.
    if (source === 'bucket' && !isValidStorageKey(path.trim())) return setProblem('bad_path');
    setProblem(null);
    setResult(null);
    setProgress(null);
    setRunning(true);
    const controller = new AbortController();
    stopper.current = controller;
    const client = browserSupabase();
    const outcome =
      source === 'upload' && file
        ? await importFile(client, datasetId, { label: name, file }, { onProgress: setProgress, signal: controller.signal })
        : await importFromBucket(datasetId, { label: name, path }, { close: (id) => failImport(client, id), onProgress: setProgress, signal: controller.signal });
    setRunning(false);
    stopper.current = null;
    if (outcome.ok) {
      setResult({ importId: outcome.importId, label: name, counts: outcome.counts });
      setLabel('');
      setFile(null);
      setPicker((n) => n + 1);
      setPath('');
    } else {
      setProblem(outcome.problem);
    }
    // Even a stopped import may have brought items.
    if (outcome.importId) onFinished();
  }

  const share = progress && progress.sourceSize > 0 ? progress.cursor.bytes / progress.sourceSize : 0;
  const sentence = (code: ImportProblem) => (code === 'forbidden' || code === 'signed_out' || code === 'invalid' ? tError(code) : t(`problems.${code}`));

  return (
    <section aria-labelledby="import-title" className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <h2 id="import-title" className="type-heading text-ink">
          {t('title')}
        </h2>
        <InfoPopover label={tCommon('info')}>
          <p className="text-sm text-muted">{t('lead')}</p>
        </InfoPopover>
      </div>

      <form method="post" noValidate onSubmit={submit} className="flex max-w-2xl flex-col gap-5">
        <Segmented
          label={t('source')}
          value={source}
          onChange={(next) => {
            setSource(next);
            setShape(null);
            setProblem(null);
          }}
          options={[
            { value: 'upload', label: t('upload') },
            { value: 'bucket', label: t('bucket') },
          ]}
          className="w-fit"
        />

        {source === 'upload' ? (
          <Field label={t('file')} hint={t('fileHint')} error={shape === 'noFile' ? t('problems.noFile') : undefined}>
            <FileInput
              key={picker}
              choose={t('choose')}
              none={t('none')}
              fileName={file?.name ?? null}
              accept={MANIFEST_TYPES}
              disabled={running}
              onChange={(event) => {
                const chosen = event.target.files?.[0] ?? null;
                setFile(chosen);
                if (chosen && !label.trim()) setLabel(stem(chosen.name));
              }}
            />
          </Field>
        ) : (
          <Field label={t('path')} hint={t('pathHint', { prefix })} error={problem === 'bad_path' || problem === 'manifest_missing' ? t(`problems.${problem}`) : undefined}>
            <Input
              value={path}
              placeholder={t('pathPlaceholder')}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={running}
              onChange={(event) => setPath(event.target.value)}
              onBlur={() => {
                if (path.trim() && !label.trim()) setLabel(stem(path.trim()));
              }}
              className="font-mono"
            />
          </Field>
        )}

        <Field label={t('label')} hint={t('labelHint')} error={shape === 'noLabel' ? t('problems.noLabel') : undefined}>
          <Input value={label} maxLength={LABEL_LENGTH} autoComplete="off" disabled={running} onChange={(event) => setLabel(event.target.value)} />
        </Field>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" loading={running}>
            {running ? t('running') : t('start')}
          </Button>
          {running ? (
            <Button variant="ghost" onClick={() => stopper.current?.abort()}>
              {t('cancel')}
            </Button>
          ) : (
            (file !== null || path.trim().length > 0 || label.trim().length > 0 || result !== null) && (
              <Button
                variant="ghost"
                onClick={() => {
                  setFile(null);
                  setPath('');
                  setLabel('');
                  setPicker((n) => n + 1);
                  setShape(null);
                  setProblem(null);
                  setResult(null);
                  setProgress(null);
                }}
              >
                {t('discard')}
              </Button>
            )
          )}
        </div>
      </form>

      {running && (
        <div className="flex max-w-2xl flex-col gap-2" aria-live="polite">
          <Progress value={progress?.cursor.bytes ?? 0} max={progress?.sourceSize ?? 1} label={t('progress')} />
          <p className="flex flex-wrap gap-x-4 font-mono text-[0.8125rem] text-muted tabular-nums">
            <span className="text-ink">{format.number(share, { style: 'percent' })}</span>
            <span>{t('read', { lines: progress?.cursor.lines ?? 0 })}</span>
            {progress && (
              <span>
                {tCounts('rejected')} {format.number(progress.counts.rejected)}
              </span>
            )}
          </p>
        </div>
      )}

      {problem && problem !== 'bad_path' && problem !== 'manifest_missing' && (
        <p role="alert" className="max-w-2xl text-sm text-bad">
          {sentence(problem)}
        </p>
      )}

      {result && (
        <div className="flex max-w-3xl flex-col gap-4 rounded-lg border border-line bg-surface p-5" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-medium text-ink">{t('finished')}</h3>
            {result.counts.rejected + result.counts.mismatched > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setProblemsOpen(true)}>
                {tImports('showProblems')}
              </Button>
            )}
          </div>
          <ImportFigures counts={result.counts} />
          <ProblemsDialog importId={problemsOpen ? result.importId : null} label={result.label} onClose={() => setProblemsOpen(false)} />
        </div>
      )}
    </section>
  );
}
