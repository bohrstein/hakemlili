/**
 * The command line's way to the database: the web app's key API (`/api/v1`, D-044) over HTTPS. `apiClient` is an
 * `RpcClient`, so every typed wrapper of `@hakemli/db` works through it as it does with a session; a refusal comes back
 * with the state the wrapper reads, and the wrapper turns it into the same `DbError` the console sees.
 */
import { DbError, type KeyIdentity, type RpcClient } from '@hakemli/db';
import { z } from 'zod';

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<unknown> }>;

/** The API's words for a refusal, as the database states the wrappers read, for an answer that names no state. */
const STATE_OF: Record<string, string> = {
  signed_out: '28000',
  forbidden: '42501',
  invalid: '22023',
  not_found: 'P0002',
  conflict: '23505',
  in_use: '55006',
  over_budget: 'HK429',
};

/** How often a call is tried when the server says "too often", and how long it waits first (doubling each time). */
export const RETRIES = 4;
export const FIRST_WAIT_MS = 1000;

type Answer = { data: unknown } | { error: string; state?: string };
const refusalShape = z.object({ error: z.string(), state: z.string().optional() });

/** An answer is `{ data }` with the key there (null included) or `{ error, state? }`; anything else is unreadable. */
function answerOf(raw: unknown): Answer | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if ('error' in raw) return refusalShape.safeParse(raw).data ?? null;
  return 'data' in raw ? { data: (raw as { data: unknown }).data } : null;
}

export type ApiClient = RpcClient & {
  /** What the key is, its budget and what it may call. Counts as a call. */
  whoami(): Promise<KeyIdentity & { functions: string[] }>;
};

export function apiClient({ base, key, fetch, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }: { base: string; key: string; fetch: Fetch; wait?: (ms: number) => Promise<void> }): ApiClient {
  const headers = { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json' };

  /** One request, retried while the server asks to slow down. Null when nothing came back. */
  async function send(path: string, init: { method: string; body?: string }): Promise<{ status: number; answer: Answer | null } | null> {
    for (let attempt = 0; ; attempt += 1) {
      let response: Awaited<ReturnType<Fetch>>;
      try {
        response = await fetch(`${base}${path}`, { ...init, headers });
      } catch {
        return null;
      }
      const answer = answerOf(await response.json().catch(() => null));
      if (response.status === 429 && answer && 'error' in answer && answer.error === 'too_often' && attempt < RETRIES) {
        await wait(FIRST_WAIT_MS * 2 ** attempt);
        continue;
      }
      return { status: response.status, answer };
    }
  }

  /** A refusal as the database would have stated it; an answer we cannot read as no state at all (`unavailable`). */
  const refusal = (answer: Answer | null) => ({ code: answer && 'error' in answer ? (answer.state ?? STATE_OF[answer.error] ?? answer.error) : 'unreadable' });

  return {
    async rpc(fn, args) {
      const sent = await send(`/rpc/${encodeURIComponent(fn)}`, { method: 'POST', body: JSON.stringify(args ?? {}) });
      if (!sent) return { data: null, error: { code: 'network' } };
      if (sent.status === 200 && sent.answer && 'data' in sent.answer) return { data: sent.answer.data, error: null };
      return { data: null, error: refusal(sent.answer) };
    },
    async whoami() {
      const sent = await send('/whoami', { method: 'GET' });
      if (!sent) throw new DbError('unavailable');
      const identity = z.object({
        data: z.object({ org: z.string().uuid(), slug: z.string(), role: z.enum(['editor', 'viewer']), name: z.string(), dailyLimit: z.number(), usedToday: z.number(), functions: z.array(z.string()) }),
      });
      const parsed = identity.safeParse(sent.answer);
      if (sent.status === 200 && parsed.success) return parsed.data.data;
      if (sent.answer && 'error' in sent.answer) {
        const code = sent.answer.error;
        throw new DbError(code === 'signed_out' || code === 'over_budget' || code === 'forbidden' ? code : 'unavailable');
      }
      throw new DbError(sent.status === 200 ? 'unexpected' : 'unavailable');
    },
  };
}
