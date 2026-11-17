/**
 * The web app's public settings (docs/engineering/setup.md). They are public by design: row-level security protects
 * the data, not the secrecy of these values. Each is read by its full name so the build can inline it for the browser.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
/** Empty on a laptop without a captcha: the sign-in form then shows no widget and sends no token. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

/** Without the project's address and key nobody can sign in; pages say so instead of failing. */
export const AUTH_CONFIGURED = SUPABASE_URL !== '' && SUPABASE_ANON_KEY !== '';

export const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';

/** The origin of the Supabase project, for the content security policy. Null when it is missing or malformed. */
export function supabaseOrigin(): string | null {
  try {
    return new URL(SUPABASE_URL).origin;
  } catch {
    return null;
  }
}
