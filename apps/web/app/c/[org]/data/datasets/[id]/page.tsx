import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getDataset, listFields, listImports, listItems } from '@hakemli/db';
import { DatasetDetail } from '@/components/datasets/DatasetDetail';
import { ITEMS_PAGE } from '@/components/datasets/pageSize';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function load(id: string) {
  return UUID.test(id) ? getDataset(await serverSupabase(), id) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const dataset = await load((await params).id).catch(() => null);
  return dataset ? { title: dataset.name } : {};
}

/** One dataset: its items, fields and imports. A dataset of another organization is a page that does not exist. */
export default async function DatasetPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'data', 'datasets', id) });
  const dataset = await load(id);
  if (!dataset || dataset.orgId !== org.id) notFound();
  const supabase = await serverSupabase();
  const [fields, imports, items] = await Promise.all([listFields(supabase, id), listImports(supabase, id), listItems(supabase, id, { limit: ITEMS_PAGE })]);
  return <DatasetDetail org={org} initial={{ dataset, fields, imports, items }} />;
}
