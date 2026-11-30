import { redirect } from 'next/navigation';
import { orgPath } from '@/lib/paths';

/**
 * Where a study's results used to live. A study now opens on its results; an old link, its view in the address
 * included, goes there.
 */
export default async function ResultsPage({ params, searchParams }: { params: Promise<{ org: string; id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { org, id } = await params;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) for (const one of [value ?? []].flat()) query.append(key, one);
  const search = query.toString();
  redirect(`${orgPath(org, 'studies', id)}${search ? `?${search}` : ''}`);
}
