/**
 * Helpers for database tests. Each test runs inside one transaction that is always rolled back, acting as different
 * roles the way Supabase would: `authenticated` with token claims, `anon`, or the service role.
 */
import pg from 'pg';
import { inject } from 'vitest';

export interface Person {
  id: string;
  email: string;
}

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';

/** SQLSTATE codes the tests name. */
export const DENIED = '42501';

export class Tx {
  constructor(private readonly client: pg.Client) {}

  async rows<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.client.query(text, params)).rows as T[];
  }

  /** The first column of the first row. */
  async value<T = unknown>(text: string, params: unknown[] = []): Promise<T> {
    const result = await this.client.query({ text, values: params, rowMode: 'array' });
    return (result.rows[0] as unknown[] | undefined)?.[0] as T;
  }

  async count(table: string, where = 'true', params: unknown[] = []): Promise<number> {
    return Number(await this.value(`select count(*) from ${table} where ${where}`, params));
  }

  /**
   * Runs a statement that is expected to fail and returns its SQLSTATE, or null when it succeeded.
   * A savepoint keeps the surrounding transaction usable either way.
   */
  async errorOf(text: string, params: unknown[] = []): Promise<string | null> {
    await this.client.query('savepoint probe');
    try {
      await this.client.query(text, params);
      await this.client.query('release savepoint probe');
      return null;
    } catch (error) {
      await this.client.query('rollback to savepoint probe');
      return (error as { code?: string }).code ?? 'unknown';
    }
  }

  /**
   * The wrappers' view of the database, as PostgREST gives it to a browser: `rpc(fn, args)` calls `public.<fn>` with
   * named arguments as the role this transaction is acting as, and answers `{ data, error }` the same way (a set as an
   * array of rows, a scalar as itself, a failure as its SQLSTATE). Each call runs inside a savepoint, so a refusal
   * leaves the transaction usable.
   */
  get rpc(): { rpc(fn: string, args?: Record<string, unknown>): Promise<{ data: unknown; error: { code?: string; message?: string } | null }> } {
    const client = this.client;
    return {
      async rpc(fn, args = {}) {
        if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Error('not a function name');
        const shape = await client.query<{ retset: boolean; names: string[] | null; types: string[] }>(
          `select p.proretset as retset, p.proargnames as names,
                  array(select format_type(t, null) from unnest(p.proargtypes) t) as types
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`,
          [fn],
        );
        const found = shape.rows[0];
        if (!found) return { data: null, error: { code: 'PGRST202', message: 'no such function' } };
        const names = Object.keys(args);
        const values = names.map((name) => {
          const value = args[name];
          const type = found.types[(found.names ?? []).indexOf(name)];
          // pg would send a JavaScript array as a Postgres array literal; a jsonb argument wants JSON.
          return type === 'jsonb' && value !== null && value !== undefined ? JSON.stringify(value) : value;
        });
        const call = `public.${fn}(${names.map((name, i) => `${name} => $${i + 1}`).join(', ')})`;
        await client.query('savepoint rpc');
        try {
          const result = found.retset ? await client.query(`select * from ${call}`, values) : await client.query(`select ${call} as value`, values);
          await client.query('release savepoint rpc');
          // PostgREST answers in JSON: a timestamp arrives as text, not as a Date.
          const data: unknown = found.retset ? result.rows : (result.rows[0]?.value ?? null);
          return { data: data === null ? null : JSON.parse(JSON.stringify(data)), error: null };
        } catch (error) {
          await client.query('rollback to savepoint rpc');
          return { data: null, error: { code: (error as { code?: string }).code, message: (error as Error).message } };
        }
      },
    };
  }

  private async become(role: string | null, claims: Record<string, unknown> | null): Promise<void> {
    await this.client.query(role ? `set local role ${role}` : 'reset role');
    await this.client.query(`select set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : '']);
  }

  /** Act as a signed-in user. */
  as(person: Person): Promise<void> {
    return this.become('authenticated', { sub: person.id, email: person.email, role: 'authenticated' });
  }

  /** Act as a visitor with no session. */
  anon(): Promise<void> {
    return this.become('anon', { role: 'anon' });
  }

  /** Act as the service role (us, never a deployed app). */
  service(): Promise<void> {
    return this.become('service_role', { role: 'service_role' });
  }

  /** Act as the database owner, to arrange fixtures. */
  admin(): Promise<void> {
    return this.become(null, null);
  }

  // ── fixtures: call these as admin ────────────────────────────────────────────────────────────────────────────────

  /**
   * A person who already has an account, as a fixture. Call it while acting as the database owner: it steps around the
   * sign-up gate (0002), which would refuse an address nobody invited. To test the gate itself, use `signUp`.
   */
  person(email: string, { confirmed = true }: { confirmed?: boolean } = {}): Promise<Person> {
    return existingAccount(this.client, email, { confirmed });
  }

  /** What Supabase Auth does on a first sign-in: insert the account, through the sign-up gate. */
  async signUp(email: string | null): Promise<Person> {
    const id = await this.value<string>(`insert into auth.users (email) values ($1) returning id`, [email]);
    return { id, email: email ?? '' };
  }

  /** A first sign-in at the reviewer door (0020): Auth inserts the account with the form's metadata. */
  async signUpReviewer(email: string): Promise<Person> {
    const id = await this.value<string>(`insert into auth.users (email, raw_user_meta_data) values ($1, '{"door": "reviewer"}') returning id`, [email]);
    return { id, email };
  }

  /** What Supabase Auth does for an anonymous sign-in: a row without an address (0020). */
  async signUpAnonymous(): Promise<Person> {
    const id = await this.value<string>(`insert into auth.users (email, is_anonymous) values (null, true) returning id`);
    return { id, email: '' };
  }

  /** Sets one of our switches (0020), as the database owner. */
  async setting(key: 'reviewer_signup' | 'public_tests', value: 'open' | 'closed'): Promise<void> {
    await this.client.query(`select public.ops_setting_set($1, $2)`, [key, value]);
  }

  async org(slug: string): Promise<string> {
    return this.value<string>(`insert into public.organizations (slug, name) values ($1, $1) returning id`, [slug]);
  }

  async member(org: string, person: Person, role: Role): Promise<void> {
    await this.client.query(`insert into public.org_members (org_id, user_id, role) values ($1, $2, $3)`, [org, person.id, role]);
  }

  /** A person who is already a member of `org` with `role`. */
  async memberOf(org: string, email: string, role: Role): Promise<Person> {
    const person = await this.person(email);
    await this.member(org, person, role);
    return person;
  }
}

/**
 * Inserts an account as a fixture, around the sign-up gate (0002): triggers are off for this one statement. The
 * connection must be the database owner's. Works inside a transaction and outside one.
 */
export async function existingAccount(client: pg.Client, email: string, { confirmed = true }: { confirmed?: boolean } = {}): Promise<Person> {
  await client.query(`set session_replication_role = replica`);
  try {
    const { rows } = await client.query(
      `insert into auth.users (email, email_confirmed_at) values ($1, case when $2 then now() end) returning id`,
      [email, confirmed],
    );
    return { id: rows[0].id as string, email };
  } finally {
    await client.query(`set session_replication_role = origin`).catch(() => undefined);
  }
}

/** A plain connection, for the few tests that need two sessions at once. Close it with `end()`. */
export async function connect(): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: inject('dbUrl') });
  await client.connect();
  return client;
}

/** Inside an open transaction on `client`, act as a signed-in user. */
export async function actAs(client: pg.Client, person: Person): Promise<void> {
  await client.query('set local role authenticated');
  await client.query(`select set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({ sub: person.id, email: person.email, role: 'authenticated' }),
  ]);
}

/** Resolves once the session with backend id `pid` is waiting for a lock, or after `timeoutMs` if it never does. */
export async function waitUntilBlocked(observer: pg.Client, pid: number, timeoutMs = 3000): Promise<boolean> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const { rows } = await observer.query(`select wait_event_type from pg_stat_activity where pid = $1`, [pid]);
    if (rows[0]?.wait_event_type === 'Lock') return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

/** Runs `fn` in a transaction on the test database and rolls it back, whatever happens. */
export async function inTx<T>(fn: (db: Tx) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: inject('dbUrl') });
  await client.connect();
  try {
    await client.query('begin');
    return await fn(new Tx(client));
  } finally {
    await client.query('rollback').catch(() => undefined);
    await client.end();
  }
}
