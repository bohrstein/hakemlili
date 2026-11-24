import { NextResponse, type NextRequest } from 'next/server';
import { REVIEWER_SIGN_IN, fromOurOwnPage } from '@/lib/paths';
import { serverSupabase } from '@/lib/supabase/server';

/**
 * Ends the session. A form posts here; a request from another site is refused, so no page elsewhere can sign a
 * person out by tricking their browser.
 */
export async function POST(request: NextRequest) {
  if (!fromOurOwnPage(request.headers, request.nextUrl.origin)) return new NextResponse(null, { status: 403 });
  // Back to the door the person came in by: one of two fixed places, so the form cannot send anyone elsewhere.
  const form = await request.formData().catch(() => null);
  const door = form?.get('door') === 'reviewer' ? REVIEWER_SIGN_IN : '/login';
  const supabase = await serverSupabase();
  await supabase.auth.signOut().catch(() => undefined);
  // 303: the browser follows with a GET.
  return NextResponse.redirect(new URL(door, request.url), { status: 303 });
}
