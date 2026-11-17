import { NextResponse, type NextRequest } from 'next/server';
import { fromOurOwnPage } from '@/lib/paths';
import { serverSupabase } from '@/lib/supabase/server';

/**
 * Ends the session. A form posts here; a request from another site is refused, so no page elsewhere can sign a
 * person out by tricking their browser.
 */
export async function POST(request: NextRequest) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new NextResponse(null, { status: 403 });
  const supabase = await serverSupabase();
  await supabase.auth.signOut().catch(() => undefined);
  // 303: the browser follows with a GET.
  return NextResponse.redirect(new URL('/login', request.url), { status: 303 });
}
