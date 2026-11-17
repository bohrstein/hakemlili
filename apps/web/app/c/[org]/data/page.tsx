import { redirect } from 'next/navigation';
import { orgPath } from '@/lib/paths';

/** Data opens on its datasets. */
export default async function Data({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  redirect(orgPath(org, 'data', 'datasets'));
}
