'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { REPORT_LIMITS, REPORT_SLUG, reportSlug } from '@hakemli/core';
import type { ConnectionRecord } from '@hakemli/db';
import { Button, Dialog, Field, FileInput, Input, Select } from '@hakemli/ui';

export type Published = { id: string; slug: string; media: number; scripts: number; sizeBytes: number };
type Problem = 'title' | 'slug' | 'file' | 'too_large' | 'not_html' | 'too_many' | 'forbidden' | 'not_configured' | 'unavailable' | 'invalid' | 'not_found';
const KNOWN = new Set<Problem>(['too_large', 'not_html', 'too_many', 'forbidden', 'not_configured', 'invalid', 'not_found']);

/** The document gzipped in this tab: the server takes about 4.5 MB, a report is mostly text. */
async function gzip(file: File): Promise<Blob> {
  return new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

/**
 * Upload an HTML report: a title, a slug (from the title unless changed), the connection its media comes from, and the
 * file. The server seals it and finds the bucket objects it names; the answer says how many, before any link exists.
 */
export function UploadDialog({ open, onClose, orgId, connections, onPublished }: { open: boolean; onClose: () => void; orgId: string; connections: ConnectionRecord[]; onPublished: (published: Published) => void }) {
  const t = useTranslations('reports.upload');
  const tCommon = useTranslations('common');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState<string | null>(null);
  const [connection, setConnection] = useState(connections[0]?.id ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const shownSlug = slug ?? reportSlug(title);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = title.trim();
    if (!name || name.length > REPORT_LIMITS.titleLength) return setProblem('title');
    if (!REPORT_SLUG.test(shownSlug)) return setProblem('slug');
    if (!file) return setProblem('file');
    if (file.size > REPORT_LIMITS.bytes) return setProblem('too_large');
    setProblem(null);
    setBusy(true);
    try {
      const packed = await gzip(file);
      if (packed.size > REPORT_LIMITS.uploadBytes) return setProblem('too_large');
      const form = new FormData();
      form.set('org', orgId);
      form.set('title', name);
      form.set('slug', shownSlug);
      if (connection) form.set('connection', connection);
      form.set('file', packed, 'report.html.gz');
      const response = await fetch('/api/reports', { method: 'POST', body: form });
      const body = (await response.json().catch(() => null)) as (Published & { code?: string }) | null;
      if (!response.ok || !body) {
        const code = body?.code as Problem | undefined;
        return setProblem(code && KNOWN.has(code) ? code : 'unavailable');
      }
      onPublished(body);
      setTitle('');
      setSlug(null);
      setFile(null);
    } catch {
      setProblem('unavailable');
    } finally {
      setBusy(false);
    }
  }

  const fieldProblem = problem === 'title' || problem === 'slug' || problem === 'file' ? problem : null;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('title')}
      description={t('lead')}
      closeLabel={tCommon('close')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button variant="primary" type="submit" form="report-upload" loading={busy}>
            {t('submit')}
          </Button>
        </>
      }
    >
      <form id="report-upload" onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label={t('name')} error={fieldProblem === 'title' ? t('problems.title') : undefined}>
          <Input value={title} maxLength={REPORT_LIMITS.titleLength} onChange={(event) => setTitle(event.target.value)} autoFocus />
        </Field>
        <Field label={t('slug')} hint={t('slugHint')} error={fieldProblem === 'slug' ? t('problems.slug') : undefined}>
          <Input value={shownSlug} maxLength={40} className="font-mono" onChange={(event) => setSlug(event.target.value.toLowerCase())} />
        </Field>
        <Field label={t('connection')} hint={t('connectionHint')}>
          <Select value={connection} onChange={(event) => setConnection(event.target.value)}>
            <option value="">{t('noConnection')}</option>
            {connections.map((c) => (
              <option key={c.id} value={c.id}>
                {t('connectionOption', { name: c.name, prefix: c.prefix })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('file')} hint={t('fileHint', { max: REPORT_LIMITS.bytes / 1_000_000 })} error={fieldProblem === 'file' ? t('problems.file') : undefined}>
          <FileInput choose={t('choose')} none={t('none')} fileName={file?.name ?? null} accept=".html,.htm,text/html" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </Field>
        {problem && !fieldProblem && (
          <p role="alert" className="text-sm text-bad">
            {t(`problems.${problem}`)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
