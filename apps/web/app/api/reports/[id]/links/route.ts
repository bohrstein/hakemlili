import type { NextRequest } from 'next/server';
import { fromOurOwnPage } from '@/lib/paths';
import { linkDeps } from '@/lib/routeDeps';
import { createLink } from '@/lib/reportRoutes';

export const dynamic = 'force-dynamic';

/** A new share link to a report, its address shown once. Editors and up; from our own pages only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  return createLink(id, body, await linkDeps());
}
