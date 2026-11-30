'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useMemo, useState } from 'react';
import { mediaPath } from '@hakemli/core';
import type { DatasetField, Item, ItemPart, ImportSummary } from '@hakemli/db';
import { Button, EmptyState, Field, Select, cn } from '@hakemli/ui';

/**
 * The items of a dataset, a page at a time, each with its inputs (prompt) and its output as a reviewer would get them:
 * text inline, files through the media route. The page never holds a link of its own; `/api/media` checks the person and
 * redirects to a short-lived link, so images are plain `<img>` (AGENTS.md, hard rule 3).
 */
export function ItemList({
  shown,
  more,
  connectionId,
  total,
  fields,
  imports,
  onImport,
}: {
  shown: Item[];
  /** Loads the next page; absent when there is none. */
  more?: { loading: boolean; load: () => void };
  connectionId: string;
  total: number;
  /** Dataset's inferred field schema; drives the filter row. */
  fields?: readonly DatasetField[];
  /** Known imports of the dataset, so the banner can show the one's label when its id is in the address. */
  imports?: readonly ImportSummary[];
  onImport?: () => void;
}) {
  const t = useTranslations('datasets.items');
  const tImport = useTranslations('datasets.import');
  const format = useFormatter();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const importFilter = search.get('import') ?? null;
  const [filters, setFilters] = useState<Record<string, string>>({});

  // One import's items as a scoped view; read from the address so a refresh keeps the view.
  const scopedByImport = useMemo(() => (importFilter ? shown.filter((item) => item.importId === importFilter) : shown), [shown, importFilter]);
  const importLabel = useMemo(() => imports?.find((i) => i.id === importFilter)?.label ?? null, [imports, importFilter]);

  const clearImportFilter = useCallback(() => {
    const params = new URLSearchParams(search.toString());
    params.delete('import');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [pathname, router, search]);

  // Distinct values per filterable field, computed from the items on screen. A field with one or many distinct values
  // is left out: nothing to choose from, or too many to list sensibly.
  const filterable = useMemo(() => {
    if (!fields) return [] as { key: string; label: string; type: DatasetField['type']; values: string[] }[];
    const keep = fields.filter((field) => ['category', 'boolean', 'list'].includes(field.type));
    return keep
      .map((field) => {
        const seen = new Set<string>();
        for (const item of scopedByImport) {
          const raw = item.fields[field.key];
          if (Array.isArray(raw)) {
            for (const value of raw) if (value !== null && value !== undefined) seen.add(String(value));
          } else if (raw !== null && raw !== undefined) {
            seen.add(String(raw));
          }
        }
        const values = [...seen].sort((a, b) => a.localeCompare(b, 'tr', { sensitivity: 'base' }));
        return { key: field.key, label: field.label ?? field.key, type: field.type, values };
      })
      .filter((field) => field.values.length > 1 && field.values.length <= 40);
  }, [fields, scopedByImport]);

  const filtered = useMemo(() => {
    const active = Object.entries(filters).filter(([, value]) => value !== '');
    if (active.length === 0) return scopedByImport;
    return scopedByImport.filter((item) =>
      active.every(([key, value]) => {
        const raw = item.fields[key];
        if (Array.isArray(raw)) return raw.map(String).includes(value);
        if (raw === null || raw === undefined) return false;
        return String(raw) === value;
      }),
    );
  }, [filters, scopedByImport]);

  const activeCount = Object.values(filters).filter((value) => value !== '').length;

  if (shown.length === 0) {
    return (
      <EmptyState
        title={t('empty.title')}
        body={t('empty.body')}
        action={
          onImport && (
            <Button variant="primary" onClick={onImport}>
              {tImport('title')}
            </Button>
          )
        }
      />
    );
  }

  return (
    <section aria-label={t('label')} className="flex flex-col gap-6">
      {importFilter && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-mark/40 bg-mark/10 px-4 py-2.5 text-sm text-ink">
          <span>{t('importFilter', { label: importLabel ?? importFilter })}</span>
          <Button variant="ghost" size="sm" onClick={clearImportFilter}>
            {t('importFilterClear')}
          </Button>
        </div>
      )}
      {filterable.length > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-fill/30 p-4">
          <div className="flex flex-wrap items-end gap-3">
            {filterable.map((field) => (
              <Field key={field.key} label={field.label} className="min-w-[10rem] flex-1 max-w-[16rem]">
                <Select
                  value={filters[field.key] ?? ''}
                  onChange={(event) => setFilters((prev) => ({ ...prev, [field.key]: event.target.value }))}
                >
                  <option value="">{t('filter.all')}</option>
                  {field.values.map((value) => (
                    <option key={value} value={value}>
                      {field.type === 'boolean' ? (value === 'true' ? t('filter.yes') : t('filter.no')) : value}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
            {activeCount > 0 && (
              <Button variant="ghost" onClick={() => setFilters({})}>
                {t('filter.clear')}
              </Button>
            )}
          </div>
        </div>
      )}
      <ol className="flex flex-col gap-4">
        {filtered.map((item) => (
          <li key={item.id}>
            <ItemCard item={item} connectionId={connectionId} />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-sm text-muted tabular-nums">
          {activeCount > 0
            ? t('filteredShown', { matched: format.number(filtered.length), shown: format.number(scopedByImport.length) })
            : importFilter
              ? t('shown', { shown: format.number(scopedByImport.length), total: format.number(Math.max(total, shown.length)) })
              : t('shown', { shown: format.number(shown.length), total: format.number(Math.max(total, shown.length)) })}
        </p>
        {more && (
          <Button loading={more.loading} onClick={more.load}>
            {t('more')}
          </Button>
        )}
      </div>
    </section>
  );
}

function fieldText(value: unknown): string {
  if (Array.isArray(value)) return value.map(fieldText).join(', ');
  if (value === null || value === undefined) return '—';
  return String(value);
}

function ItemCard({ item, connectionId }: { item: Item; connectionId: string }) {
  const t = useTranslations('datasets.items');
  const outputs = item.parts.filter((part) => part.slot === 'output');
  const inputs = item.parts.filter((part) => part.slot === 'input');
  const fields = Object.entries(item.fields);

  return (
    <article className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-5">
      <header className="flex flex-col gap-2">
        <h3 className="font-mono text-sm font-medium break-all text-ink">{item.id}</h3>
        {(item.case || item.variant) && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem] text-muted">
            {item.case && (
              <span>
                {t('case')} <span className="font-mono text-ink">{item.case}</span>
              </span>
            )}
            {item.variant && (
              <span>
                {t('variant')} <span className="font-mono text-ink">{item.variant}</span>
              </span>
            )}
          </p>
        )}
        {fields.length > 0 && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
            {fields.map(([key, value]) => (
              <div key={key} className="flex min-w-0 gap-1.5">
                <dt className="font-mono text-muted">{key}</dt>
                <dd className="max-w-[32ch] truncate text-ink" title={fieldText(value)}>
                  {fieldText(value)}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </header>

      <div className={cn('grid gap-5', inputs.length > 0 && 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')}>
        {inputs.length > 0 && (
          <div className="flex min-w-0 flex-col gap-2">
            <h4 className="text-[0.8125rem] font-medium text-muted">{t('inputs')}</h4>
            <ul className="flex flex-col gap-3">
              {inputs.map((part) => (
                <li key={part.position} className="flex flex-col gap-1.5">
                  <span className="font-mono text-[0.75rem] text-muted">{part.role}</span>
                  <PartView part={part} connectionId={connectionId} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-2">
          <h4 className="text-[0.8125rem] font-medium text-muted">{t('output')}</h4>
          {outputs.length === 0 ? (
            <p className="text-sm text-muted">{t('noOutput')}</p>
          ) : (
            <div className={cn('grid gap-3', outputs.length > 1 && 'sm:grid-cols-2')}>
              {outputs.map((part) => (
                <PartView key={part.position} part={part} connectionId={connectionId} large />
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/** One part: inline text as text, a file as the browser plays it, and a sentence when the file will not open. */
export function PartView({ part, connectionId, large = false }: { part: ItemPart; connectionId: string; large?: boolean }) {
  const t = useTranslations('datasets.items');
  const [failed, setFailed] = useState(false);
  // A file may fail before the page is interactive, when no handler is listening yet: look once as the element mounts.
  const imageSeen = useCallback((node: HTMLImageElement | null) => {
    if (node?.complete && node.naturalWidth === 0) setFailed(true);
  }, []);
  const mediaSeen = useCallback((node: HTMLMediaElement | null) => {
    if (node?.error) setFailed(true);
  }, []);

  if (part.text !== null) {
    return (
      <div className={cn('overflow-y-auto rounded-lg border border-line bg-fill/50 p-3 text-sm whitespace-pre-wrap text-ink', large ? 'max-h-72' : 'max-h-40', part.format === 'code' && 'font-mono text-[0.8125rem]')}>
        {part.text}
      </div>
    );
  }
  if (!part.storageKey) return null;

  // A file is read under the connection it is in, which may not be the dataset's (D-040).
  const src = mediaPath({ kind: 'connection', id: part.source ?? connectionId }, part.storageKey);
  const name = part.storageKey.slice(part.storageKey.lastIndexOf('/') + 1);
  const frame = cn('overflow-hidden rounded-lg border border-line bg-fill/60', large ? 'max-h-[26rem]' : 'max-h-56');
  const fallback = (
    <div className="flex flex-col gap-1 rounded-lg border border-line bg-fill/50 p-3 text-sm">
      <span className="font-mono text-[0.75rem] break-all text-muted">{name}</span>
      {failed && <span className="text-bad">{t('failed')}</span>}
      <a href={src} target="_blank" rel="noopener noreferrer" className="w-fit font-medium text-ink underline underline-offset-4">
        {t('open')}
      </a>
    </div>
  );
  if (failed) return fallback;

  switch (part.modality) {
    case 'image':
      return (
        <div className={frame}>
          {/* eslint-disable-next-line @next/next/no-img-element -- customer media must not pass through the image optimiser */}
          <img ref={imageSeen} src={src} alt={name} loading="lazy" onError={() => setFailed(true)} className={cn('mx-auto h-auto w-auto object-contain', large ? 'max-h-[26rem]' : 'max-h-56')} />
        </div>
      );
    case 'video':
      return (
        <div className={frame}>
          <video ref={mediaSeen} src={src} controls preload="metadata" onError={() => setFailed(true)} className={cn('mx-auto w-full bg-canvas', large ? 'max-h-[26rem]' : 'max-h-56')} />
        </div>
      );
    case 'audio':
      return <audio ref={mediaSeen} src={src} controls preload="none" onError={() => setFailed(true)} className="w-full" />;
    default:
      // A text file: its bytes are read in the desk, where the bucket's CORS rule allows it. Here it opens.
      return (
        <div className="flex flex-col gap-1 rounded-lg border border-line bg-fill/50 p-3 text-sm">
          <span className="text-muted">{t('textFile')}</span>
          <span className="font-mono text-[0.75rem] break-all text-ink">{name}</span>
          <a href={src} target="_blank" rel="noopener noreferrer" className="w-fit font-medium text-ink underline underline-offset-4">
            {t('open')}
          </a>
        </div>
      );
  }
}
