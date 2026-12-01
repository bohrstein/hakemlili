import type { ReactNode } from 'react';
import { ConsoleProviders } from '@/components/console/Providers';
import { deskPath } from '@/lib/paths';
import { requireUser } from '@/lib/session';

/**
 * Every page of a study's desk: the room, always dark (docs/design/direction.md). Who may take the study is the
 * database's to say (`desk_*`); here only a signed-in person gets in.
 */
export default async function DeskLayout({ children, params }: { children: ReactNode; params: Promise<{ study: string }> }) {
  const { study } = await params;
  await requireUser(deskPath(study));
  return (
    <ConsoleProviders>
      <div data-theme="dark" data-skin="room" className="min-h-dvh bg-canvas text-ink">
        {children}
      </div>
    </ConsoleProviders>
  );
}
