import type { NextRequest } from 'next/server';
import { apiCall, readBody } from '@/lib/apiRoute';
import { apiDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';
// An import's batch or a study's save: a database call or two.
export const maxDuration = 30;

/**
 * Runs one console function of the key's list, with the body as its named arguments (D-044). Called by the command
 * line and agents with `Authorization: Bearer hk_…`, never from a browser page: no cookie is read, so a page elsewhere
 * gains nothing by sending one.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ fn: string }> }) {
  const { fn } = await params;
  const read = await readBody(request);
  if (!read.ok) return read.response;
  return apiCall(fn, read.body, { authorization: request.headers.get('authorization'), caller: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null }, apiDeps());
}
