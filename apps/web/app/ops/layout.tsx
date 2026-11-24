import type { ReactNode } from 'react';
import { ConsoleProviders } from '@/components/console/Providers';
import { OpsFrame } from '@/components/ops/OpsFrame';
import { opsPath } from '@/lib/paths';
import { requireStaff } from '@/lib/session';

/** Every page of our own staff's screens (P1B-04): one of our staff, or a 404. */
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const me = await requireStaff(opsPath());
  return (
    <ConsoleProviders>
      <OpsFrame email={me.email}>{children}</OpsFrame>
    </ConsoleProviders>
  );
}
