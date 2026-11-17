import type { NextRequest } from 'next/server';
import { fromOurOwnPage } from '@/lib/paths';
import { reportDeps } from '@/lib/routeDeps';
import { publishUpload } from '@/lib/reportRoutes';

export const dynamic = 'force-dynamic';
// Unpacking, scanning and sealing a large report takes a few seconds.
export const maxDuration = 30;

/** Publishes an uploaded HTML report, sealed. Editors and up; from our own pages only. */
export async function POST(request: NextRequest) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  return publishUpload(form, await reportDeps());
}
