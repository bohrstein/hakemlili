import type { NextRequest } from 'next/server';
import { checkConnectionRoute } from '@/lib/connectionCheck';
import { fromOurOwnPage } from '@/lib/paths';
import { checkDeps } from '@/lib/routeDeps';

export const dynamic = 'force-dynamic';

/** Runs the connection check with our credentials and stores the result. Editors and up; from our own pages only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const { id } = await params;
  return checkConnectionRoute(id, await checkDeps());
}
