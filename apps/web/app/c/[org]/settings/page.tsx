import { redirect } from 'next/navigation';
import { orgPath } from '@/lib/paths';

export default async function Settings({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  redirect(orgPath(org, 'settings', 'members'));
}
