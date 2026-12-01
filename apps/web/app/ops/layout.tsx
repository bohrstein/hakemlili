import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { ConsoleProviders } from '@/components/console/Providers';
import { OpsFrame } from '@/components/ops/OpsFrame';
import { opsPath } from '@/lib/paths';
import { requireStaff } from '@/lib/session';
import { SIDEBAR_COOKIE, parseSidebar } from '@/lib/sidebar';

/** Every page of our own staff's screens (P1B-04): one of our staff, or a 404. */
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff(opsPath());
  const sidebar = parseSidebar((await cookies()).get(SIDEBAR_COOKIE)?.value);
  return (
    <ConsoleProviders>
      <OpsFrame email={me.email} sidebar={sidebar}>{children}</OpsFrame>
    </ConsoleProviders>
  );
}
