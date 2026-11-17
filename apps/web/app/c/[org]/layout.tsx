import type { ReactNode } from 'react';
import { ConsoleFrame } from '@/components/console/ConsoleFrame';
import { ConsoleProviders } from '@/components/console/Providers';
import { requireOrg } from '@/lib/session';

/**
 * Every console page of one organization. A person who is not a member of it gets the same 404 as for an address
 * that does not exist (docs/product/surfaces.md).
 */
export default async function ConsoleLayout({ children, params }: { children: ReactNode; params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const { me, org } = await requireOrg(slug);
  return (
    <ConsoleProviders>
      <ConsoleFrame org={org} orgs={me.orgs} email={me.email}>
        {children}
      </ConsoleFrame>
    </ConsoleProviders>
  );
}
