'use client';

import { useTranslations } from 'next-intl';
import { Button, Field, Select } from '@hakemli/ui';
import { DEFAULTS, KINDS, LINK_STATES, SORTS, type Kind, type LinkFilter, type ReportFilters as Filters, type Sort } from '@/lib/reportFilters';

/**
 * The reports list's sort and filters as a sidebar: four labeled dropdowns stacked, a "clear" button when any filter
 * is set. The parent keeps the state (in the URL); this one only reads and reports a change. On a narrow screen the
 * sidebar sits above the list, on a wide one it sticks to the viewport.
 */
export function ReportFilters({
  value,
  studies,
  onChange,
}: {
  value: Filters;
  studies: readonly { id: string; name: string }[];
  onChange: (change: Partial<Filters>) => void;
}) {
  const t = useTranslations('reports.filter');
  const tSort = useTranslations('reports.sort');
  const dirty = value.sort !== DEFAULTS.sort || value.kind !== DEFAULTS.kind || value.study !== DEFAULTS.study || value.links !== DEFAULTS.links;

  return (
    <aside aria-label={t('legend')} className="flex flex-col gap-5 lg:sticky lg:top-6 lg:self-start">
      <Field label={t('kind.label')}>
        <Select value={value.kind} onChange={(event) => onChange({ kind: event.target.value as Kind })}>
          {KINDS.map((option) => (
            <option key={option} value={option}>
              {t(`kind.${option}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('study.label')}>
        <Select value={value.study ?? ''} onChange={(event) => onChange({ study: event.target.value || null })} disabled={studies.length === 0}>
          <option value="">{t('study.all')}</option>
          {studies.map((study) => (
            <option key={study.id} value={study.id}>
              {study.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('links.label')}>
        <Select value={value.links} onChange={(event) => onChange({ links: event.target.value as LinkFilter })}>
          {LINK_STATES.map((option) => (
            <option key={option} value={option}>
              {t(`links.${option}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={tSort('label')}>
        <Select value={value.sort} onChange={(event) => onChange({ sort: event.target.value as Sort })}>
          {SORTS.map((option) => (
            <option key={option} value={option}>
              {tSort(option)}
            </option>
          ))}
        </Select>
      </Field>
      {dirty && (
        <Button variant="ghost" onClick={() => onChange(DEFAULTS)}>
          {t('reset')}
        </Button>
      )}
    </aside>
  );
}
