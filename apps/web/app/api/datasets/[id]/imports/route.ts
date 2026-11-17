import type { NextRequest } from 'next/server';
import { beginBucketImport } from '@/lib/importRoute';
import { fromOurOwnPage } from '@/lib/paths';
import { importDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';

/** Opens an import of a manifest in the dataset's bucket. Editors and up; from our own pages only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const { id } = await params;
  return beginBucketImport(id, request, await importDeps());
}
