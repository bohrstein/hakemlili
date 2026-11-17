/**
 * Where the command line calls and with what: `HAKEMLI_API`, the web app's address, and `HAKEMLI_KEY`, an organization
 * key made in Settings > API keys (D-044). The key is read from the environment only, never from an argument, so it
 * stays out of the shell's history and out of a process list.
 */
export type CliConfig = { base: string; key: string };
export type ConfigProblem = 'no_key' | 'bad_key' | 'no_api' | 'bad_api';

const KEY = /^hk_[0-9a-f]{64}$/;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The API's base address from `HAKEMLI_API`: the app's origin, with or without `/api/v1`. HTTPS, except on this
 * machine, so the key never crosses a network in the clear.
 */
export function apiBase(value: string | undefined): string | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.has(url.hostname))) return null;
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '' && path !== '/api/v1') return null;
  return `${url.origin}/api/v1`;
}

export function configFrom(env: Record<string, string | undefined>): { ok: true; config: CliConfig } | { ok: false; problem: ConfigProblem } {
  const key = env.HAKEMLI_KEY?.trim();
  if (!key) return { ok: false, problem: 'no_key' };
  if (!KEY.test(key)) return { ok: false, problem: 'bad_key' };
  if (!env.HAKEMLI_API) return { ok: false, problem: 'no_api' };
  const base = apiBase(env.HAKEMLI_API.trim());
  if (!base) return { ok: false, problem: 'bad_api' };
  return { ok: true, config: { base, key } };
}

/** What to tell a person about a setting, without ever echoing the key. */
export const CONFIG_HELP: Record<ConfigProblem, string> = {
  no_key: 'Set HAKEMLI_KEY to an organization key (Settings > API keys). In a shell: read -s HAKEMLI_KEY && export HAKEMLI_KEY',
  bad_key: 'HAKEMLI_KEY is not an organization key: it starts with hk_ and has 64 hex characters after it.',
  no_api: 'Set HAKEMLI_API to the Hakemli address you sign in at, for example https://<your-hakemli-host>.',
  bad_api: 'HAKEMLI_API must be an https address of the app (http only on this machine), with no path other than /api/v1.',
};
