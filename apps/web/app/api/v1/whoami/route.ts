import type { NextRequest } from 'next/server';
import { apiWhoami } from '@/lib/apiRoute';
import { apiDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';

/** What an organization key is, its budget and the functions it may call (D-044). The key is the credential, not a session. */
export async function GET(request: NextRequest) {
  return apiWhoami({ authorization: request.headers.get('authorization'), caller: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null }, apiDeps());
}
