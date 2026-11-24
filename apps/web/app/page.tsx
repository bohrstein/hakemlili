import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { preferredOrg } from '@/lib/access';
import { ORG_COOKIE, orgPath, reviewerPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';

/**
 * The front door has no page of its own: it sends a member to the organization they last worked in, and anyone else
 * to the reviewer app (D-046).
 */
export default async function Home() {
  const me = await requireUser();
  const org = preferredOrg(me.orgs, (await cookies()).get(ORG_COOKIE)?.value);
  redirect(org ? orgPath(org.slug) : reviewerPath());
}
