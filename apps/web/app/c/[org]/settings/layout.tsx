import type { ReactNode } from 'react';
import { hasRole } from '@hakemli/core';
import { SettingsNav } from '@/components/settings/SettingsNav';
import { orgPath } from '@/lib/paths';
import { requireOrg } from '@/lib/session';

/** Every page of Settings starts with its pages: members, and for owners and admins the organization's keys. */
export default async function SettingsLayout({ params, children }: { params: Promise<{ org: string }>; children: ReactNode }) {
  const { org: slug } = await params;
  const { org } = await requireOrg(slug, { next: orgPath(slug, 'settings') });
  return (
    <div className="flex flex-col gap-8">
      <SettingsNav slug={slug} managesKeys={hasRole(org.role, 'admin')} />
      {children}
    </div>
  );
}
