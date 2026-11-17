import type { NextRequest } from 'next/server';
import { fromOurOwnPage } from '@/lib/paths';
import { snapshotDeps } from '@/lib/routeDeps';
import { freezeView } from '@/lib/snapshotRoute';

export const dynamic = 'force-dynamic';
// One insight query per question and dimension, then sealing: a few seconds for a long form.
export const maxDuration = 30;

/** Freezes a results view of a study into a sealed snapshot report. Editors and up; from our own pages only. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new Response(null, { status: 403 });
  const { id } = await params;
  const body: unknown = await request.json().catch(() => null);
  return freezeView(id, body, await snapshotDeps());
}
