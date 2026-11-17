'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { parseSliceDefinition, type SliceDefinition, type SliceScalar } from '@hakemli/core';
import {
  DbError,
  freezeSlice,
  listFieldValues,
  listSliceItems,
  listSlices,
  listVariants,
  previewSlice,
  removeSlice,
  saveSlice,
  type DatasetField,
  type SliceRecord,
} from '@hakemli/db';
import { Button, Dialog, EmptyState, Field, Input, SkeletonText, TBody, TD, TH, THead, TR, Table, Textarea, cn, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';

const NAME_LENGTH = 80;
/** Fields offered as filters: the breakdowns (at most 50 distinct values), a handful. */
const MAX_FILTER_FIELDS = 8;

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unavailable');

/**
 * The slices of a dataset (docs/product/studies.md, "Slice"): drafts whose definition can change, and frozen ones whose
 * list of items is kept. Any member looks; editors make, freeze and remove them.
 */
export function SlicesPanel({ datasetId, edits, fields, importLabels }: { datasetId: string; edits: boolean; fields: DatasetField[]; importLabels: string[] }) {
  const t = useTranslations('datasets.slices');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();
  const slices = useQuery({ queryKey: ['slices', datasetId], queryFn: () => listSlices(browserSupabase(), datasetId) });
  const [editing, setEditing] = useState<SliceRecord | 'new' | null>(null);
  const [freezing, setFreezing] = useState<{ slice: SliceRecord; count: number } | null>(null);
  const [removing, setRemoving] = useState<SliceRecord | null>(null);
  const [showing, setShowing] = useState<SliceRecord | null>(null);

  const refresh = () => queries.invalidateQueries({ queryKey: ['slices', datasetId] });
  const problem = (error: unknown) => {
    const code = codeOf(error);
    if (code === 'in_use') return t('problems.frozen');
    if (code === 'conflict') return t('problems.taken');
    if (code === 'invalid') return t('problems.empty');
    return tError(code);
  };

  const freeze = useMutation({
    mutationFn: (id: string) => freezeSlice(browserSupabase(), id),
    onSuccess: (count) => {
      setFreezing(null);
      toast.show({ title: t('done.frozen', { count }), tone: 'good' });
      return refresh();
    },
    onError: (error) => {
      setFreezing(null);
      toast.show({ title: problem(error), tone: 'bad' });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeSlice(browserSupabase(), id),
    onSuccess: () => {
      setRemoving(null);
      toast.show({ title: t('done.removed') });
      return refresh();
    },
    onError: (error) => {
      setRemoving(null);
      toast.show({ title: problem(error), tone: 'bad' });
    },
  });

  const askFreeze = async (slice: SliceRecord) => {
    try {
      const preview = await previewSlice(browserSupabase(), datasetId, slice.definition);
      setFreezing({ slice, count: preview.count });
    } catch (error) {
      toast.show({ title: problem(error), tone: 'bad' });
    }
  };

  const list = slices.data ?? [];
  const add = edits && (
    <Button variant="primary" onClick={() => setEditing('new')}>
      {t('add')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <p className="max-w-[70ch] text-sm text-muted">{t('lead')}</p>
        {list.length > 0 && add}
      </div>
      {slices.isPending ? (
        <SkeletonText lines={3} />
      ) : list.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} action={add || undefined} />
      ) : (
        <Table label={t('table.label')}>
          <THead>
            <TR>
              <TH>{t('table.name')}</TH>
              <TH>{t('table.state')}</TH>
              <TH numeric>{t('table.items')}</TH>
              <TH>{t('table.created')}</TH>
              <TH>
                <span className="sr-only">{t('table.actions')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {list.map((slice) => (
              <TR key={slice.id}>
                <TD className="font-medium">{slice.name}</TD>
                <TD>
                  {slice.frozenAt ? (
                    <span className="text-ink">
                      {t('frozen')} <span className="text-muted">{format.dateTime(new Date(slice.frozenAt), { dateStyle: 'medium' })}</span>
                    </span>
                  ) : (
                    <span className="text-muted">{t('draft')}</span>
                  )}
                </TD>
                <TD numeric>{slice.itemCount === null ? <DraftCount datasetId={datasetId} definition={slice.definition} /> : format.number(slice.itemCount)}</TD>
                <TD className="whitespace-nowrap text-muted">{format.dateTime(new Date(slice.createdAt), { dateStyle: 'medium' })}</TD>
                <TD className="text-right whitespace-nowrap">
                  {slice.frozenAt ? (
                    <Button variant="ghost" size="sm" onClick={() => setShowing(slice)}>
                      {t('showItems')}
                    </Button>
                  ) : (
                    edits && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => setEditing(slice)}>
                          {t('edit')}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => void askFreeze(slice)}>
                          {t('freeze')}
                        </Button>
                      </>
                    )
                  )}
                  {edits && (
                    <Button variant="ghost" size="sm" onClick={() => setRemoving(slice)}>
                      {t('remove')}
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {edits && editing !== null && (
        <SliceDialog
          datasetId={datasetId}
          slice={editing === 'new' ? null : editing}
          fields={fields}
          importLabels={importLabels}
          onClose={() => setEditing(null)}
          onSaved={(count) => {
            setEditing(null);
            toast.show({ title: count === null ? t('done.saved') : t('done.frozen', { count }), tone: 'good' });
            return refresh();
          }}
          problem={problem}
        />
      )}

      <Dialog
        open={freezing !== null}
        onClose={() => setFreezing(null)}
        title={t('freezeDialog.title', { name: freezing?.slice.name ?? '' })}
        description={t('freezeDialog.body', { count: freezing?.count ?? 0 })}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setFreezing(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="primary" loading={freeze.isPending} onClick={() => freezing && freeze.mutate(freezing.slice.id)}>
              {t('freezeDialog.confirm')}
            </Button>
          </>
        }
      />
      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={t('removeDialog.title', { name: removing?.name ?? '' })}
        description={t('removeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => removing && remove.mutate(removing.id)}>
              {t('removeDialog.confirm')}
            </Button>
          </>
        }
      />
      <SliceItemsDialog slice={showing} onClose={() => setShowing(null)} />
    </div>
  );
}

/** A draft's count, live: it changes as items arrive. */
function DraftCount({ datasetId, definition }: { datasetId: string; definition: SliceDefinition }) {
  const format = useFormatter();
  const preview = useQuery({ queryKey: ['slice-preview', datasetId, definition], queryFn: () => previewSlice(browserSupabase(), datasetId, definition) });
  return <span className="text-muted">{preview.data ? format.number(preview.data.count) : ''}</span>;
}

function SliceItemsDialog({ slice, onClose }: { slice: SliceRecord | null; onClose: () => void }) {
  const t = useTranslations('datasets.slices.itemsDialog');
  const tCommon = useTranslations('common');
  const items = useQuery({ queryKey: ['slice-items', slice?.id], queryFn: () => listSliceItems(browserSupabase(), slice?.id as string, { limit: 200 }), enabled: slice !== null });
  return (
    <Dialog open={slice !== null} onClose={onClose} title={t('title', { name: slice?.name ?? '' })} description={t('description')} closeLabel={tCommon('close')}>
      {items.isPending ? (
        <SkeletonText lines={4} />
      ) : (
        <ol className="flex max-h-[55dvh] flex-col gap-1 overflow-y-auto font-mono text-[0.8125rem]">
          {(items.data ?? []).map((item) => (
            <li key={item.position} className="flex gap-3">
              <span className="w-10 text-right text-muted tabular-nums">{item.position}</span>
              <span className="break-all text-ink">{item.id}</span>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}

type Draft = {
  name: string;
  where: Record<string, SliceScalar[]>;
  variants: string[];
  imports: string[];
  sample: boolean;
  size: string;
  seed: string;
  perVariant: boolean;
  ids: string;
};

function draftOf(slice: SliceRecord | null): Draft {
  const definition = slice?.definition ?? {};
  return {
    name: slice?.name ?? '',
    where: Object.fromEntries(Object.entries(definition.where ?? {}).map(([key, value]) => [key, Array.isArray(value) ? value : [value]])),
    variants: definition.variants ?? [],
    imports: definition.imports ?? [],
    sample: definition.sample !== undefined,
    size: String(definition.sample?.size ?? 100),
    seed: definition.sample?.seed ?? new Date().toISOString().slice(0, 10),
    perVariant: definition.sample?.perVariant ?? false,
    ids: (definition.ids ?? []).join('\n'),
  };
}

function definitionOf(draft: Draft): SliceDefinition {
  const ids = draft.ids
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (ids.length > 0) return { ids: [...new Set(ids)] };
  const where = Object.fromEntries(Object.entries(draft.where).filter(([, values]) => values.length > 0));
  return {
    ...(Object.keys(where).length > 0 ? { where } : {}),
    ...(draft.variants.length > 0 ? { variants: draft.variants } : {}),
    ...(draft.imports.length > 0 ? { imports: draft.imports } : {}),
    ...(draft.sample ? { sample: { size: Number(draft.size), seed: draft.seed.trim(), ...(draft.perVariant ? { perVariant: true } : {}) } } : {}),
  };
}

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

function Chips<T extends SliceScalar>({ label, options, chosen, onToggle, none }: { label: string; options: { value: T; items: number }[]; chosen: T[]; onToggle: (value: T) => void; none: string }) {
  const format = useFormatter();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.length === 0 && <span className="text-[0.8125rem] text-muted">{none}</span>}
      {options.map((option) => {
        const on = chosen.includes(option.value);
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(option.value)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[0.8125rem] transition-colors duration-100',
              on ? 'border-mark bg-mark text-on-mark' : 'border-line-strong text-ink hover:bg-fill',
            )}
          >
            {String(option.value)}
            <span className={cn('font-mono text-[0.75rem]', on ? 'text-on-mark/70' : 'text-muted')}>{format.number(option.items)}</span>
          </button>
        );
      })}
    </div>
  );
}

function SliceDialog({
  datasetId,
  slice,
  fields,
  importLabels,
  onClose,
  onSaved,
  problem,
}: {
  datasetId: string;
  slice: SliceRecord | null;
  fields: DatasetField[];
  importLabels: string[];
  onClose: () => void;
  onSaved: (count: number | null) => void;
  problem: (error: unknown) => string;
}) {
  const t = useTranslations('datasets.slices.dialog');
  const tSlices = useTranslations('datasets.slices');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const [draft, setDraft] = useState<Draft>(() => draftOf(slice));
  const [failure, setFailure] = useState<string | null>(null);
  const [nameProblem, setNameProblem] = useState(false);
  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  const filterFields = useMemo(() => fields.filter((f) => f.isDimension).slice(0, MAX_FILTER_FIELDS), [fields]);
  const values = useQuery({
    queryKey: ['field-values', datasetId, filterFields.map((f) => f.key)],
    queryFn: async () => Object.fromEntries(await Promise.all(filterFields.map(async (f) => [f.key, await listFieldValues(browserSupabase(), datasetId, f.key)] as const))),
  });
  const variants = useQuery({ queryKey: ['variants', datasetId], queryFn: () => listVariants(browserSupabase(), datasetId) });

  // The count follows the definition, a moment after the last change.
  const definition = useMemo(() => definitionOf(draft), [draft]);
  const parsed = parseSliceDefinition(definition);
  const [settled, setSettled] = useState(definition);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(definition), 300);
    return () => clearTimeout(timer);
  }, [definition]);
  const preview = useQuery({
    queryKey: ['slice-preview', datasetId, settled],
    queryFn: () => previewSlice(browserSupabase(), datasetId, settled),
    enabled: parseSliceDefinition(settled).ok,
  });

  const save = useMutation({
    mutationFn: async (andFreeze: boolean) => {
      const id = await saveSlice(browserSupabase(), datasetId, { ...(slice ? { id: slice.id } : {}), name: draft.name.trim(), definition });
      return andFreeze ? freezeSlice(browserSupabase(), id) : null;
    },
    onSuccess: (count) => onSaved(count),
    onError: (error) => setFailure(problem(error)),
  });

  function submit(event: { preventDefault(): void }, andFreeze: boolean) {
    event.preventDefault();
    const name = draft.name.trim();
    if (name.length === 0 || name.length > NAME_LENGTH) return setNameProblem(true);
    setNameProblem(false);
    setFailure(null);
    if (!parsed.ok) return setFailure(tSlices('problems.invalid'));
    save.mutate(andFreeze);
  }

  const idsGiven = draft.ids.trim().length > 0;

  return (
    <Dialog open onClose={onClose} title={slice ? t('titleEdit') : t('titleNew')} closeLabel={tCommon('close')} className="w-[min(44rem,calc(100vw-2rem))]">
      <form method="post" noValidate onSubmit={(event) => submit(event, false)} className="flex max-h-[70dvh] flex-col gap-5 overflow-y-auto pr-1">
        <Field label={t('name')} error={nameProblem ? tSlices('problems.name') : undefined}>
          <Input autoFocus autoComplete="off" maxLength={NAME_LENGTH} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
        </Field>

        <fieldset disabled={idsGiven} className={cn('flex flex-col gap-4', idsGiven && 'opacity-50')}>
          {filterFields.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-[0.8125rem] font-medium text-ink">{t('filters')}</span>
                <span className="text-[0.8125rem] text-muted">{t('filtersHint')}</span>
              </div>
              {filterFields.map((f) => (
                <div key={f.key} className="flex flex-col gap-1.5">
                  <span className="font-mono text-[0.75rem] text-muted">{f.label ?? f.key}</span>
                  <Chips
                    label={f.label ?? f.key}
                    options={values.data?.[f.key] ?? []}
                    chosen={draft.where[f.key] ?? []}
                    none={t('none')}
                    onToggle={(value) => set({ where: { ...draft.where, [f.key]: toggle(draft.where[f.key] ?? [], value) } })}
                  />
                </div>
              ))}
            </div>
          )}
          {(variants.data?.length ?? 0) > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[0.8125rem] font-medium text-ink">{t('variants')}</span>
              <Chips label={t('variants')} options={(variants.data ?? []).map((v) => ({ value: v.variant, items: v.items }))} chosen={draft.variants} none={t('none')} onToggle={(value) => set({ variants: toggle(draft.variants, value) })} />
            </div>
          )}
          {importLabels.length > 1 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[0.8125rem] font-medium text-ink">{t('imports')}</span>
              <div role="group" aria-label={t('imports')} className="flex flex-wrap gap-1.5">
                {importLabels.map((label) => {
                  const on = draft.imports.includes(label);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ imports: toggle(draft.imports, label) })}
                      className={cn('inline-flex h-8 items-center rounded-md border px-2.5 text-[0.8125rem]', on ? 'border-mark bg-mark text-on-mark' : 'border-line-strong text-ink hover:bg-fill')}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
              <input type="checkbox" checked={draft.sample} onChange={(event) => set({ sample: event.target.checked })} className="size-4 accent-[var(--hk-ink)]" />
              {t('sample')}
            </label>
            {draft.sample && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('sampleSize')}>
                  <Input type="number" min={1} max={100000} inputMode="numeric" value={draft.size} onChange={(event) => set({ size: event.target.value })} />
                </Field>
                <Field label={t('seed')} hint={t('seedHint')}>
                  <Input value={draft.seed} maxLength={100} autoComplete="off" spellCheck={false} onChange={(event) => set({ seed: event.target.value })} className="font-mono" />
                </Field>
                {(variants.data?.length ?? 0) > 1 && (
                  <label className="flex items-center gap-2 text-[0.8125rem] text-ink sm:col-span-2">
                    <input type="checkbox" checked={draft.perVariant} onChange={(event) => set({ perVariant: event.target.checked })} className="size-4 accent-[var(--hk-ink)]" />
                    {t('perVariant')}
                  </label>
                )}
              </div>
            )}
          </div>
        </fieldset>

        <Field label={t('ids')} hint={t('idsHint')}>
          <Textarea rows={3} value={draft.ids} spellCheck={false} onChange={(event) => set({ ids: event.target.value })} className="font-mono text-[0.8125rem]" />
        </Field>

        <div aria-live="polite" className="flex flex-col gap-1.5 rounded-lg border border-line bg-fill/60 p-3 text-sm">
          {preview.data && parsed.ok ? (
            <>
              <span className="font-medium text-ink">{t('preview', { count: preview.data.count })}</span>
              {preview.data.missing > 0 && <span className="text-bad">{t('previewMissing', { count: preview.data.missing })}</span>}
              {preview.data.first.length > 0 && (
                <span className="font-mono text-[0.75rem] break-all text-muted">
                  {t('previewFirst')}: {preview.data.first.join(', ')}
                  {preview.data.count > preview.data.first.length ? ` +${format.number(preview.data.count - preview.data.first.length)}` : ''}
                </span>
              )}
            </>
          ) : (
            <span className="text-muted">{parsed.ok ? t('checking') : tSlices('problems.invalid')}</span>
          )}
        </div>

        {failure && (
          <p role="alert" className="text-sm text-bad">
            {failure}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" loading={save.isPending && save.variables === false}>
            {t('saveDraft')}
          </Button>
          <Button variant="primary" loading={save.isPending && save.variables === true} onClick={(event) => submit(event, true)}>
            {t('saveFreeze')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
