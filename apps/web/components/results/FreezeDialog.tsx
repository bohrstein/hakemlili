'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { REPORT_LIMITS, isShareableView } from '@hakemli/core';
import { Button, Dialog, Field, Input, buttonClass } from '@hakemli/ui';
import { LinkDialog } from '@/components/reports/LinkDialog';
import { orgPath } from '@/lib/paths';
import type { ResultsView } from '@/lib/results';

type Problem = 'title' | 'forbidden' | 'not_configured' | 'invalid' | 'personal' | 'unavailable';
const KNOWN = new Set<Problem>(['forbidden', 'not_configured', 'invalid', 'personal']);

/**
 * Freeze the view on screen into a report (docs/product/insights.md, "Frozen snapshot"): its numbers as they are now,
 * which later answers do not change, ready to share by link. A view by reviewer cannot leave the company.
 */
export function FreezeDialog({ open, onClose, org, study, view, viewText }: { open: boolean; onClose: () => void; org: string; study: { id: string; name: string }; view: ResultsView; viewText: string }) {
  const t = useTranslations('results.freeze');
  const tCommon = useTranslations('common');
  const [title, setTitle] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ id: string; title: string } | null>(null);
  const [linking, setLinking] = useState(false);
  const shownTitle = title ?? t('defaultTitle', { name: study.name }).slice(0, REPORT_LIMITS.titleLength);
  const personal = !isShareableView(view);

  function close() {
    setMade(null);
    setTitle(null);
    setProblem(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = shownTitle.trim();
    if (!name || name.length > REPORT_LIMITS.titleLength) return setProblem('title');
    setProblem(null);
    setBusy(true);
    try {
      const response = await fetch(`/api/studies/${study.id}/snapshot`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: name, by: view.by, filters: view.filters }) });
      const body = (await response.json().catch(() => null)) as { id: string; title: string; code?: string } | null;
      if (!response.ok || !body) {
        const code = body?.code as Problem | undefined;
        return setProblem(code && KNOWN.has(code) ? code : 'unavailable');
      }
      setMade({ id: body.id, title: body.title });
    } catch {
      setProblem('unavailable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dialog
        open={open && !linking}
        onClose={close}
        title={made ? t('madeTitle') : t('title')}
        description={made ? t('madeLead', { title: made.title }) : t('lead')}
        closeLabel={tCommon('close')}
        footer={
          made ? (
            <>
              <Link href={orgPath(org, 'reports')} className={buttonClass({ variant: 'ghost' })}>
                {t('reports')}
              </Link>
              <Button variant="primary" onClick={() => setLinking(true)}>
                {t('link')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>
                {tCommon('cancel')}
              </Button>
              <Button variant="primary" type="submit" form="results-freeze" loading={busy} disabled={personal}>
                {t('submit')}
              </Button>
            </>
          )
        }
      >
        {!made && (
          <form id="results-freeze" onSubmit={submit} className="flex flex-col gap-4" noValidate>
            <p className="rounded-lg border border-line bg-fill/60 px-3 py-2 text-[0.8125rem] text-muted">{viewText}</p>
            <Field label={t('name')} error={problem === 'title' ? t('problems.title') : undefined}>
              <Input value={shownTitle} maxLength={REPORT_LIMITS.titleLength} onChange={(event) => setTitle(event.target.value)} autoFocus />
            </Field>
            {(personal || (problem && problem !== 'title')) && (
              <p role="alert" className="text-sm text-bad">
                {personal ? t('problems.personal') : t(`problems.${problem as Exclude<Problem, 'title'>}`)}
              </p>
            )}
          </form>
        )}
      </Dialog>
      <LinkDialog
        open={linking}
        onClose={() => {
          setLinking(false);
          close();
        }}
        report={made}
        onMade={() => {}}
      />
    </>
  );
}
