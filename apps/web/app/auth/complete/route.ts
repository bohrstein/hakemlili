import { NextResponse, type NextRequest } from 'next/server';
import { claimMemberships, whoami } from '@hakemli/db';
import { safeNext } from '@/lib/paths';
import { serverSupabase } from '@/lib/supabase/server';

/**
 * Where the sign-in form sends a person once their code was accepted. It turns their open invitations into
 * memberships (once; calling it again changes nothing) and then goes where they were heading.
 */
export async function GET(request: NextRequest) {
  const supabase = await serverSupabase();
  const me = await whoami(supabase).catch(() => null);
  if (!me) return NextResponse.redirect(new URL('/login', request.url));
  // Joining can wait for the next sign-in if the database stumbles here: the person is signed in either way.
  await claimMemberships(supabase).catch(() => 0);
  const next = safeNext(request.nextUrl.searchParams.get('next'));
  return NextResponse.redirect(new URL(next ?? '/', request.url));
}
