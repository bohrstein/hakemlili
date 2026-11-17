import { redirect } from 'next/navigation';
import { orgPath } from '@/lib/paths';

/** The console's home arrives with studies (Phase 1a). Until then the organization opens on its data. */
export default async function OrgHome({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  redirect(orgPath(org, 'data', 'datasets'));
}
