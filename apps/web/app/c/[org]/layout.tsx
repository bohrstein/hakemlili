import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { myTutorialSeen } from '@hakemli/db';
import { ConsoleFrame } from '@/components/console/ConsoleFrame';
import { ConsoleProviders } from '@/components/console/Providers';
import { requireOrg } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';
import { SIDEBAR_COOKIE, parseSidebar } from '@/lib/sidebar';

/**
 * Every console page of one organization. A person who is not a member of it gets the same 404 as for an address
 * that does not exist (docs/product/surfaces.md).
 */
export default async function ConsoleLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { me, org } = await requireOrg(slug);
  // The sidebar as the person left it, so the first paint is right.
  const sidebar = parseSidebar((await cookies()).get(SIDEBAR_COOKIE)?.value);
  // On error, default to seen so the tutorial does not block the console.
  const tutorialSeen = await myTutorialSeen(await serverSupabase()).catch(() => true);
  return (
    <ConsoleProviders>
      <ConsoleFrame org={org} orgs={me.orgs} email={me.email} sidebar={sidebar} tutorialSeen={tutorialSeen}>
        {children}
      </ConsoleFrame>
    </ConsoleProviders>
  );
}
