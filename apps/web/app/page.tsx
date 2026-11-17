import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { preferredOrg } from '@/lib/access';
import { ORG_COOKIE, orgPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';

/** The front door has no page of its own: it sends a person to the organization they last worked in. */
export default async function Home() {
  const me = await requireUser();
  const org = preferredOrg(me.orgs, (await cookies()).get(ORG_COOKIE)?.value);
  redirect(org ? orgPath(org.slug) : '/no-access');
}
