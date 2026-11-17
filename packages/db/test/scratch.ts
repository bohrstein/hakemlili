/**
 * The scratch database: a throwaway local Postgres cluster for tests and for trying migrations by hand.
 * Never a hosted project (docs/engineering/database.md).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRATCH_DIR = join(PACKAGE_DIR, '.scratch');
const DATA_DIR = join(SCRATCH_DIR, 'pgdata');
const FIRST_PORT = 55440;

export const DATABASE = 'hakemli_test';

/** A Postgres tool, from HAKEMLI_PG_BIN or the PATH. */
function tool(name: 'initdb' | 'pg_ctl'): string {
  const dir = process.env.HAKEMLI_PG_BIN;
  const path = dir ? join(dir, name) : name;
  const probe = spawnSync(path, ['--version'], { stdio: 'ignore' });
  if (probe.error || probe.status !== 0) {
    throw new Error(
      `Cannot run "${name}". Database tests need PostgreSQL 15 or newer: put its bin folder on the PATH, ` +
        'set HAKEMLI_PG_BIN to it, or set HAKEMLI_TEST_DATABASE_URL to a local database.',
    );
  }
  return path;
}

function running(): boolean {
  return existsSync(join(DATA_DIR, 'PG_VERSION')) && spawnSync(tool('pg_ctl'), ['-D', DATA_DIR, 'status'], { stdio: 'ignore' }).status === 0;
}

/** The port of the running cluster: line four of postmaster.pid. */
function runningPort(): number {
  const lines = readFileSync(join(DATA_DIR, 'postmaster.pid'), 'utf8').split('\n');
  return Number(lines[3]);
}

function freePort(from: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const attempt = (port: number) => {
      if (port > from + 50) return reject(new Error(`no free port between ${from} and ${from + 50}`));
      const server = createServer();
      server.once('error', () => attempt(port + 1));
      server.once('listening', () => server.close(() => resolve(port)));
      server.listen(port, '127.0.0.1');
    };
    attempt(from);
  });
}

export function scratchUrl(port: number, database = DATABASE): string {
  return `postgres://postgres@127.0.0.1:${port}/${database}`;
}

/** Starts the cluster if it is not running. `started` says whether this call started it. */
export async function startScratch(): Promise<{ port: number; started: boolean }> {
  if (running()) return { port: runningPort(), started: false };
  const env = { ...process.env, LANG: 'C', LC_ALL: 'C' }; // a default locale makes initdb fail on macOS
  if (!existsSync(join(DATA_DIR, 'PG_VERSION'))) {
    mkdirSync(SCRATCH_DIR, { recursive: true });
    execFileSync(tool('initdb'), ['-D', DATA_DIR, '-U', 'postgres', '--auth=trust', '--locale=C', '--encoding=UTF8'], { env, stdio: 'ignore' });
  }
  const port = await freePort(FIRST_PORT);
  // TCP on loopback only; no unix socket, so a long checkout path cannot exceed the socket path limit.
  const options = `-p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''`;
  execFileSync(tool('pg_ctl'), ['-D', DATA_DIR, '-l', join(SCRATCH_DIR, 'postgres.log'), '-w', '-o', options, 'start'], { env, stdio: 'ignore' });
  return { port, started: true };
}

export function stopScratch(): void {
  if (running()) execFileSync(tool('pg_ctl'), ['-D', DATA_DIR, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
}

/** Stops the cluster and deletes its files. */
export function removeScratch(): void {
  stopScratch();
  rmSync(SCRATCH_DIR, { recursive: true, force: true });
}

/** A test database must be on this machine. This is the guard against pointing tests at a hosted project. */
export function assertLocal(url: string): void {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    throw new Error(`HAKEMLI_TEST_DATABASE_URL points at "${host}". Database tests run only against a local database.`);
  }
}
