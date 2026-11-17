import type { NextRequest } from 'next/server';
import { stepBucketImport } from '@/lib/importRoute';
import { fromOurOwnPage } from '@/lib/paths';
import { importDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';
// One step reads at most 1 MiB and writes at most 1,000 lines; it ends in well under a second.
export const maxDuration = 10;

/** Runs the next step of an import from the bucket. Editors and up; from our own pages only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const { id } = await params;
  return stepBucketImport(id, await importDeps());
}
