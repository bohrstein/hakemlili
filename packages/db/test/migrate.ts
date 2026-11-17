/** Applies the migrations to a test database, and takes a fingerprint of the schema to prove they are idempotent. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { DATABASE, PACKAGE_DIR } from './scratch';

export const MIGRATIONS_DIR = join(PACKAGE_DIR, 'migrations');
const SHIM = join(PACKAGE_DIR, 'test', 'auth-shim.sql');
const NAME = /^(\d{4})_[a-z0-9_]+\.sql$/;

/** Migration file names in the order they apply. Throws when a name is malformed or a number is missing or repeated. */
export function listMigrations(dir: string = MIGRATIONS_DIR): string[] {
  const names = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
  names.forEach((name, index) => {
    const match = NAME.exec(name);
    if (!match) throw new Error(`migration "${name}" is not named NNNN_what.sql`);
    if (Number(match[1]) !== index + 1) throw new Error(`migration "${name}" should be number ${String(index + 1).padStart(4, '0')}`);
  });
  return names;
}

export async function applyMigrations(client: pg.ClientBase, dir: string = MIGRATIONS_DIR): Promise<void> {
  for (const name of listMigrations(dir)) {
    try {
      await client.query(readFileSync(join(dir, name), 'utf8'));
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }
}

/** Makes `url` ready for tests. `fresh` drops and recreates the database first (the scratch cluster only). */
export async function prepareDatabase(url: string, { fresh }: { fresh: boolean }): Promise<void> {
  if (fresh) {
    const maintenance = new URL(url);
    maintenance.pathname = '/postgres';
    const admin = new pg.Client({ connectionString: maintenance.toString() });
    await admin.connect();
    try {
      await admin.query(`drop database if exists ${DATABASE} with (force)`);
      await admin.query(`create database ${DATABASE}`);
      // Tests write and roll back. Autovacuum analyzing a table while a test holds thousands of uncommitted rows sees
      // an empty table, and the next plan loops over every row under row-level security (a 10,000-line import then
      // takes minutes, depending on when autovacuum happened to run). The scratch cluster is ours and its database is
      // dropped after every run, so it runs without.
      await admin.query(`alter system set autovacuum = off`);
      await admin.query(`select pg_reload_conf()`);
    } finally {
      await admin.end();
    }
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(readFileSync(SHIM, 'utf8'));
    await applyMigrations(client);
  } finally {
    await client.end();
  }
}

/**
 * Everything a migration can change in `public` and `private`, as sorted rows: columns, constraints, indexes,
 * policies, functions with their settings and grants, table grants and triggers. Two equal fingerprints mean the
 * second run of the migrations changed nothing. Grant lists are compared as sets: repeating a grant can reorder the
 * entries, and their order means nothing.
 */
export async function schemaFingerprint(client: pg.ClientBase): Promise<Record<string, unknown[]>> {
  const q = async (text: string) => (await client.query(text)).rows;
  return {
    columns: await q(`select table_schema, table_name, column_name, data_type, is_nullable, column_default, is_identity
                      from information_schema.columns where table_schema in ('public', 'private') order by 1, 2, ordinal_position`),
    constraints: await q(`select n.nspname, c.conrelid::regclass::text as on_table, c.conname, pg_get_constraintdef(c.oid) as def
                          from pg_constraint c join pg_namespace n on n.oid = c.connamespace
                          where n.nspname in ('public', 'private') order by 1, 2, 3`),
    indexes: await q(`select schemaname, tablename, indexname, indexdef from pg_indexes
                      where schemaname in ('public', 'private') order by 1, 2, 3`),
    tables: await q(`select n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity, (select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a) as acl
                     from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname in ('public', 'private') and c.relkind in ('r', 'S') order by 1, 2`),
    policies: await q(`select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check
                       from pg_policies where schemaname in ('public', 'private') order by 1, 2, 3`),
    functions: await q(`select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args,
                               pg_get_function_result(p.oid) as result, p.prosecdef, p.provolatile, p.proconfig::text as config,
                               p.prosrc, (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a) as acl
                        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname in ('public', 'private') order by 1, 2, 3`),
    // Triggers on our tables, and ours on someone else's (the sign-up gate sits on auth.users).
    triggers: await q(`select t.tgrelid::regclass::text as on_table, t.tgname, pg_get_triggerdef(t.oid) as def
                       from pg_trigger t
                       join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
                       join pg_proc f on f.oid = t.tgfoid join pg_namespace fn on fn.oid = f.pronamespace
                       where not t.tgisinternal and (n.nspname in ('public', 'private') or fn.nspname in ('public', 'private'))
                       order by 1, 2`),
    schemas: await q(`select nspname, (select string_agg(a::text, ',' order by a::text) from unnest(nspacl) a) as acl from pg_namespace where nspname in ('public', 'private') order by 1`),
  };
}
