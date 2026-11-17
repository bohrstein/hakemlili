import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { listKeys } from '@hakemli/db';
import { Keys } from '@/components/settings/Keys';
import { appOrigin } from '@/lib/origin';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('keys');
  return { title: t('title') };
}

/** The organization's keys for the command line and coding agents (D-044). Owners and admins only, as the database says. */
export default async function KeysPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  // Anyone below an admin gets the same answer as a stranger: there is no such page for them.
  const { org } = await requireOrg(slug, { min: 'admin', next: orgPath(slug, 'settings', 'keys') });
  const keys = await listKeys(await serverSupabase(), org.id);
  return <Keys org={org} initialKeys={keys} apiAddress={`${await appOrigin()}/api/v1`} />;
}
