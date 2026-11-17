import type { NextRequest } from 'next/server';
import { getMedia } from '@/lib/media';
import { mediaDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';

/** A redirect to a short-lived link for one file, for a member of the organization that owns it. */
export async function GET(request: NextRequest) {
  return getMedia(request.nextUrl, await mediaDeps('get'));
}
