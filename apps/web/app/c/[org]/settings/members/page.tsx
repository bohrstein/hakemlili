import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { hasRole } from '@hakemli/core';
import { listInvites, listMembers } from '@hakemli/db';
import { Members } from '@/components/members/Members';
import { appOrigin } from '@/lib/origin';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('members');
  return { title: t('title') };
}

/** Who is in the organization. Every member may look; admins and owners may invite, change roles and remove. */
export default async function MembersPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { me, org } = await requireOrg(slug, { next: orgPath(slug, 'settings', 'members') });
  const supabase = await serverSupabase();
  const manages = hasRole(org.role, 'admin');
  // Invitations are asked for only by someone the database would answer.
  const [members, invites] = await Promise.all([listMembers(supabase, org.id), manages ? listInvites(supabase, org.id) : Promise.resolve([])]);
  return <Members org={org} myId={me.userId} initialMembers={members} initialInvites={invites} signInAddress={`${await appOrigin()}/login`} />;
}
