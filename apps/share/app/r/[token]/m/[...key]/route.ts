import type { NextRequest } from 'next/server';
import { shareDeps } from '@/lib/deps';
import { mediaResponse } from '@/lib/share';

export const dynamic = 'force-dynamic';

/** A short-lived link to one picture or clip of the report a live private link opens, and to nothing else. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string; key: string[] }> }) {
  const { token, key } = await params;
  return mediaResponse(token, key, await shareDeps(request.nextUrl.origin));
}
