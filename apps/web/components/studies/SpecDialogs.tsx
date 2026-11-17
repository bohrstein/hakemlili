'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { readSpecText, specText } from '@hakemli/core';
import { Button, CodeBlock, Dialog, Field, Textarea, useToast } from '@hakemli/ui';

/**
 * "Copy as spec": the study as one document (docs/product/studies.md, "Spec"). Pasted into a new study, it makes the same
 * study again: the same items, form, pairing, audience and seed.
 */
export function CopySpecDialog({ open, spec, onClose }: { open: boolean; spec: Record<string, unknown>; onClose: () => void }) {
  const t = useTranslations('studies.spec');
  const tCommon = useTranslations('common');
  const toast = useToast();
  return (
    <Dialog open={open} onClose={onClose} title={t('copyTitle')} description={t('copyBody')} closeLabel={tCommon('close')} className="w-[min(46rem,calc(100vw-2rem))]">
      <CodeBlock code={specText(spec)} label={t('copyTitle')} copyLabel={t('copy')} onCopied={() => toast.show({ title: t('copied'), tone: 'good' })} className="max-h-[55dvh] overflow-y-auto" />
    </Dialog>
  );
}

/** A spec pasted back: only its being one JSON object is checked here; the editor then shows what is wrong with it. */
export function PasteSpecDialog({ open, onClose, onLoad }: { open: boolean; onClose: () => void; onLoad: (spec: Record<string, unknown>) => void }) {
  const t = useTranslations('studies.spec');
  const tCommon = useTranslations('common');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (open) return;
    setText('');
    setProblem(null);
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('pasteTitle')}
      description={t('pasteBody')}
      closeLabel={tCommon('close')}
      className="w-[min(46rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {tCommon('cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              const read = readSpecText(text);
              if (read.ok) onLoad(read.spec);
              else setProblem(t(`problems.${read.reason}`));
            }}
          >
            {t('load')}
          </Button>
        </>
      }
    >
      <Field label={t('pasteLabel')} error={problem ?? undefined}>
        <Textarea
          rows={12}
          value={text}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setText(event.target.value);
            setProblem(null);
          }}
          className="font-mono text-[0.8125rem]"
        />
      </Field>
    </Dialog>
  );
}
