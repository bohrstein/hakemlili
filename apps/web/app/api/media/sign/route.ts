import type { NextRequest } from 'next/server';
import { signMedia } from '@/lib/media';
import { mediaDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';

/** Short-lived links for many files of one context at once. */
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  return signMedia(body, await mediaDeps('sign'));
}
