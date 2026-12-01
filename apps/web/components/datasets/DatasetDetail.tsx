'use client';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useState } from 'react';
import { hasRole } from '@hakemli/core';
import { getDataset, listFields, listImports, listItems, type Dataset, type DatasetField, type ImportSummary, type Item, type Membership } from '@hakemli/db';
import { ArrowLeftIcon, Button, Tab, TabList, TabPanel, Tabs } from '@hakemli/ui';
import { PageTitle } from '@/components/page/PageTitle';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { FieldsTable } from './FieldsTable';
import { ImportHistory } from './ImportHistory';
import { ImportPanel } from './ImportPanel';
import { ItemList } from './ItemList';
import { SlicesPanel } from './SlicesPanel';
import { VariantsPanel } from './VariantsPanel';
import { ITEMS_PAGE } from './pageSize';

// A key's name, the same in every language.
const IMPORT_KEY = 'I';
const VIEWS = ['items', 'fields', 'slices', 'variants', 'imports'] as const;
type View = (typeof VIEWS)[number];

export type DatasetInitial = { dataset: Dataset; fields: DatasetField[]; imports: ImportSummary[]; items: Item[] };

/**
 * One dataset. Its views, each an address (`?view=`): its items with their media, the fields inferred from them, its
 * slices, its variants across its studies, and the imports that brought them. An empty dataset opens on its imports,
 * where the first one starts.
 */
export function DatasetDetail({ org, initial }: { org: Membership; initial: DatasetInitial }) {
  const t = useTranslations('datasets');
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const queries = useQueryClient();
  const edits = hasRole(org.role, 'editor');
  const id = initial.dataset.id;

  const dataset = useQuery({ queryKey: ['dataset', id], queryFn: async () => (await getDataset(browserSupabase(), id)) ?? initial.dataset, initialData: initial.dataset });
  const fields = useQuery({ queryKey: ['fields', id], queryFn: () => listFields(browserSupabase(), id), initialData: initial.fields });
  const imports = useQuery({ queryKey: ['imports', id], queryFn: () => listImports(browserSupabase(), id), initialData: initial.imports });
  // Here, not in the list: the list is not on screen while an import runs, and the import must still refresh it.
  const items = useInfiniteQuery({
    queryKey: ['items', id],
    queryFn: ({ pageParam }) => listItems(browserSupabase(), id, { after: pageParam, limit: ITEMS_PAGE }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.length === ITEMS_PAGE ? (last.at(-1)?.id ?? null) : null),
    initialData: { pages: [initial.items], pageParams: [null] },
  });

  // The view without an address is decided once, as the page opens: a finished import must not move the person away
  // from its result.
  const [opening] = useState<View>(initial.dataset.itemCount > 0 ? 'items' : 'imports');
  const asked = search.get('view');
  const view: View = VIEWS.includes(asked as View) ? (asked as View) : opening;
  const show = useCallback(
    (next: string) => {
      const params = new URLSearchParams(search.toString());
      params.set('view', next);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, search],
  );

  /** After an import: everything it may have changed. */
  const refresh = useCallback(
    () =>
      Promise.all(
        [['dataset', id], ['fields', id], ['imports', id], ['items', id], ['datasets', org.id]].map((queryKey) => queries.invalidateQueries({ queryKey })),
      ),
    [id, org.id, queries],
  );

  useKey(IMPORT_KEY, () => show('imports'), edits && view !== 'imports');

  const { name, connectionName, connectionPrefix, itemCount } = dataset.data;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <Link href={orgPath(org.slug, 'data', 'datasets')} className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm text-muted hover:text-ink">
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('detail.back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <PageTitle title={name} info={t('detail.info')} />
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              <span>{t('detail.items', { count: itemCount })}</span>
              <span aria-hidden>·</span>
              <span>{connectionName}</span>
              <span className="font-mono text-[0.8125rem]">{connectionPrefix}/</span>
            </p>
          </div>
          {edits && view !== 'imports' && (
            <Button variant="primary" kbd={IMPORT_KEY} onClick={() => show('imports')}>
              {t('import.title')}
            </Button>
          )}
        </div>
      </div>

      <Tabs value={view} onValueChange={show} className="flex flex-col gap-8">
        <TabList label={t('detail.tabs.label')}>
          <Tab value="items">{t('detail.tabs.items')}</Tab>
          <Tab value="fields">{t('detail.tabs.fields')}</Tab>
          <Tab value="slices">{t('detail.tabs.slices')}</Tab>
          <Tab value="variants">{t('detail.tabs.variants')}</Tab>
          <Tab value="imports">{t('detail.tabs.imports')}</Tab>
        </TabList>
        <TabPanel value="items" className="focus-visible:outline-none">
          <ItemList
            shown={items.data.pages.flat()}
            more={items.hasNextPage ? { loading: items.isFetchingNextPage, load: () => void items.fetchNextPage() } : undefined}
            connectionId={dataset.data.connectionId}
            total={itemCount}
            fields={fields.data}
            imports={imports.data}
            onImport={edits ? () => show('imports') : undefined}
          />
        </TabPanel>
        <TabPanel value="fields" className="focus-visible:outline-none">
          <FieldsTable datasetId={id} fields={fields.data} edits={edits} />
        </TabPanel>
        <TabPanel value="slices" className="focus-visible:outline-none">
          <SlicesPanel datasetId={id} edits={edits} fields={fields.data} importLabels={[...new Set(imports.data.map((m) => m.label))]} connectionId={dataset.data.connectionId} />
        </TabPanel>
        <TabPanel value="variants" className="focus-visible:outline-none">
          {/* Asked only while on screen: every study of the dataset is read for it. */}
          {view === 'variants' && <VariantsPanel org={org} datasetId={id} />}
        </TabPanel>
        <TabPanel value="imports" className="flex flex-col gap-12 focus-visible:outline-none">
          {edits && <ImportPanel datasetId={id} prefix={connectionPrefix} onFinished={refresh} />}
          <ImportHistory imports={imports.data} edits={edits} onRefresh={refresh} />
        </TabPanel>
      </Tabs>
    </div>
  );
}
