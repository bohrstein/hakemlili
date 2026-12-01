import type { ReactNode } from 'react';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';

/**
 * Every page of Settings: asking for membership here sends a signed-out person back to Settings after signing in. The
 * pages themselves are reached from the sidebar's Settings group (D-051); keys are an owner's and an admin's (D-044).
 */
export default async function SettingsLayout({ params, children }: { params: Promise<{ org: string }>; children: ReactNode }) {
  const { org: slug } = await params;
  await requireOrg(slug, { next: orgPath(slug, 'settings') });
  return children;
}
