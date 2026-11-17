import type { NextRequest } from 'next/server';
import { shareDeps } from '@/lib/deps';
import { reportResponse } from '@/lib/share';

export const dynamic = 'force-dynamic';

/** The report a private link opens (docs/architecture/security.md, "Share links"). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return reportResponse(token, request.headers.get('user-agent'), await shareDeps(request.nextUrl.origin));
}
