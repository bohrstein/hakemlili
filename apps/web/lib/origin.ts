import 'server-only';

import { headers } from 'next/headers';

/**
 * The origin people reach this app at, for an address shown to a person (the sign-in address an admin passes on):
 * the configured one, or what this request came in on when none is configured, as on a laptop.
 */
export async function appOrigin(): Promise<string> {
  try {
    if (process.env.HAKEMLI_APP_ORIGIN) return new URL(process.env.HAKEMLI_APP_ORIGIN).origin;
  } catch {
    // A malformed setting: fall through to the request.
  }
  const request = await headers();
  const host = request.get('x-forwarded-host') ?? request.get('host') ?? 'localhost';
  return `${request.get('x-forwarded-proto') ?? 'http'}://${host}`;
}
