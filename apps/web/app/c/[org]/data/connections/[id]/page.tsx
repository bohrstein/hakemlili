import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getConnection } from '@hakemli/db';
import { ConnectionDetail } from '@/components/connections/ConnectionDetail';
import { brokerRoleArn, gcsReader, readerOrigins } from '@/lib/bucket';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function load(id: string) {
  return UUID.test(id) ? getConnection(await serverSupabase(), id) : null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const connection = await load((await params).id).catch(() => null);
  return connection ? { title: connection.name } : {};
}

/** One connection. A connection of another organization is a page that does not exist. */
export default async function ConnectionPage({ params }: { params: Promise<{ org: string; id: string }> }) {
  const { org: slug, id } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'data', 'connections', id) });
  const connection = await load(id);
  if (!connection || connection.orgId !== org.id) notFound();
  return <ConnectionDetail org={org} initial={connection} brokerRoleArn={brokerRoleArn()} gcsReader={gcsReader()} origins={readerOrigins()} />;
}
