import { redirect } from 'next/navigation';
import { opsPath } from '@/lib/paths';

/** /ops opens on the quality queue. The layout has already checked the caller is one of our staff. */
export default function OpsHome() {
  redirect(opsPath('kalite'));
}
