'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { DbError, FIELD_TYPES, FIELD_VISIBILITY, confirmFields, type DatasetField, type FieldType, type FieldVisibility } from '@hakemli/db';
import { Button, InfoPopover, Select, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

type Draft = Record<string, { type: FieldType; visibility: FieldVisibility }>;
const draftOf = (fields: DatasetField[]): Draft => Object.fromEntries(fields.map((field) => [field.key, { type: field.type, visibility: field.visibility }]));

/**
 * The fields inferred from a dataset's items. The type is a guess until an editor confirms it; after that, an import
 * whose value does not fit is reported (docs/product/content-model.md, "Fields"). One button confirms them all, as
 * they stand on the screen.
 */
export function FieldsTable({ datasetId, fields, edits }: { datasetId: string; fields: DatasetField[]; edits: boolean }) {
  const t = useTranslations('datasets.fields');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();
  const [draft, setDraft] = useState<Draft>(() => draftOf(fields));

  // A new import may bring new fields: they join the draft without undoing a change not yet saved.
  useEffect(() => {
    setDraft((current) => ({ ...draftOf(fields), ...Object.fromEntries(Object.entries(current).filter(([key]) => fields.some((field) => field.key === key))) }));
  }, [fields]);

  const save = useMutation({
    mutationFn: () =>
      confirmFields(
        browserSupabase(),
        datasetId,
        fields.map((field) => ({ key: field.key, label: field.label, type: draft[field.key]?.type ?? field.type, visibility: draft[field.key]?.visibility ?? field.visibility })),
      ),
    onSuccess: () => {
      toast.show({ title: t('saved'), tone: 'good' });
      return queries.invalidateQueries({ queryKey: ['fields', datasetId] });
    },
    onError: (error) => toast.show({ title: tError(error instanceof DbError ? error.code : 'unavailable'), tone: 'bad' }),
  });

  if (fields.length === 0) return <p className="max-w-[60ch] text-sm text-muted">{t('empty')}</p>;

  const unsaved = fields.some((field) => !field.confirmed || draft[field.key]?.type !== field.type || draft[field.key]?.visibility !== field.visibility);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <InfoPopover label={tCommon('info')}>
          <p className="text-sm text-muted">{t('lead')}</p>
        </InfoPopover>
        {edits && (
          <Button variant={unsaved ? 'primary' : 'secondary'} loading={save.isPending} onClick={() => save.mutate()}>
            {t('save')}
          </Button>
        )}
      </div>
      <Table label={t('label')}>
        <THead>
          <TR>
            <TH>{t('key')}</TH>
            <TH>{t('type')}</TH>
            <TH>{t('visibility')}</TH>
            <TH numeric>{t('values')}</TH>
            <TH>{t('state')}</TH>
          </TR>
        </THead>
        <TBody>
          {fields.map((field) => {
            const current = draft[field.key] ?? { type: field.type, visibility: field.visibility };
            const set = (change: Partial<Draft[string]>) => setDraft((all) => ({ ...all, [field.key]: { ...current, ...change } }));
            return (
              <TR key={field.key}>
                <TD className="font-mono text-[0.8125rem] font-medium">{field.key}</TD>
                <TD>
                  {edits ? (
                    <div className="w-36">
                      <Select aria-label={t('typeOf', { key: field.key })} value={current.type} disabled={save.isPending} onChange={(event) => set({ type: event.target.value as FieldType })} className="h-9">
                        {FIELD_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(`types.${type}`)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    t(`types.${field.type}`)
                  )}
                </TD>
                <TD>
                  {edits ? (
                    <div className="w-32">
                      <Select
                        aria-label={t('visibilityOf', { key: field.key })}
                        value={current.visibility}
                        disabled={save.isPending}
                        onChange={(event) => set({ visibility: event.target.value as FieldVisibility })}
                        className="h-9"
                      >
                        {FIELD_VISIBILITY.map((visibility) => (
                          <option key={visibility} value={visibility}>
                            {t(`visibilities.${visibility}`)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <span className="text-muted">{t(`visibilities.${field.visibility}`)}</span>
                  )}
                </TD>
                <TD numeric>{format.number(field.distinctCount)}</TD>
                <TD>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={field.confirmed ? 'text-ink' : 'text-muted'}>{field.confirmed ? t('confirmed') : t('guessed')}</span>
                    {field.isDimension && <span className="rounded-md border border-line-strong px-1.5 py-0.5 text-[0.75rem] text-muted">{t('dimension')}</span>}
                  </span>
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}
