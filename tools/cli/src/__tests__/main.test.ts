import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { Fetch } from '../http';
import { main, type Io } from '../main';

const KEY = `hk_${'ab12'.repeat(16)}`;
const ORG = '7f3c2a10-0000-4000-8000-000000000001';
const STUDY = 'a0000000-0000-4000-8000-0000000000aa';
const ENV = { HAKEMLI_KEY: KEY, HAKEMLI_API: 'https://hakemli.example' };
const identity = { org: ORG, slug: 'acme', role: 'editor', name: 'CI', dailyLimit: 1000, usedToday: 1, functions: [] };

const folder = mkdtempSync(join(tmpdir(), 'hakemli-cli-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

function io(env: Record<string, string | undefined>, reply: (url: string) => { status: number; body: unknown } | 'throw' = () => ({ status: 200, body: { data: identity } })) {
  const out: string[] = [];
  const err: string[] = [];
  const fetch: Fetch = vi.fn(async (url) => {
    const answer = reply(url);
    if (answer === 'throw') throw new Error('ECONNREFUSED');
    return { status: answer.status, json: async () => answer.body };
  });
  const value: Io = { env, fetch, out: (text) => out.push(text), err: (text) => err.push(text) };
  return { io: value, out, err, fetch, json: (lines: string[]) => JSON.parse(lines.join('')) as unknown };
}

describe('main', () => {
  it('prints the answer as JSON on stdout and ends with 0', async () => {
    const run = io(ENV);
    expect(await main(['whoami'], run.io)).toBe(0);
    expect(run.json(run.out)).toEqual(identity);
    expect(run.err).toEqual([]);
    expect(run.fetch).toHaveBeenCalledWith('https://hakemli.example/api/v1/whoami', expect.objectContaining({ method: 'GET' }));
  });

  it('names a missing or wrong setting, ends with 2 and calls nothing; the key never appears', async () => {
    for (const [env, problem] of [
      [{}, 'no_key'],
      [{ ...ENV, HAKEMLI_KEY: `${KEY}x` }, 'bad_key'],
      [{ HAKEMLI_KEY: KEY }, 'no_api'],
      [{ ...ENV, HAKEMLI_API: 'http://hakemli.example' }, 'bad_api'],
    ] as const) {
      const run = io(env);
      expect(await main(['datasets'], run.io)).toBe(2);
      expect(run.json(run.err)).toMatchObject({ error: problem });
      expect(run.err.join('')).not.toContain(KEY.slice(3, 20));
      expect(run.fetch).not.toHaveBeenCalled();
    }
  });

  it('runs help and blind without settings', async () => {
    const help = io({});
    expect(await main([], help.io)).toBe(0);
    expect(help.json(help.out)).toMatchObject({ usage: expect.stringContaining('hakemli blind') });

    const manifest = join(folder, 'm.jsonl');
    writeFileSync(manifest, `${JSON.stringify({ id: 'p1-a', case: 'p1', variant: 'model-a', output: [{ type: 'video', path: 's3://media/runs/model-a/p1.mp4' }] })}\n`);
    const out = join(folder, 'plan');
    const blind = io({});
    await import('node:fs').then((fs) => fs.mkdirSync(out));
    expect(await main(['blind', manifest, '--to', 's3://media/blind/', '--out', out], blind.io)).toBe(0);
    expect(readFileSync(join(out, 'manifest.blind.jsonl'), 'utf8')).toMatch(/s3:\/\/media\/blind\/[0-9a-f]{32}\.mp4/);
    // The script runs; the map is its owner's alone.
    expect(statSync(join(out, 'copy-blind.sh')).mode & 0o777).toBe(0o755);
    expect(statSync(join(out, 'blind-map.json')).mode & 0o777).toBe(0o600);
    // A second run never writes over the first.
    const again = io({});
    expect(await main(['blind', manifest, '--to', 's3://media/blind/', '--out', out], again.io)).toBe(2);
    expect(again.json(again.err)).toMatchObject({ error: 'exists' });
    expect(blind.fetch).not.toHaveBeenCalled();
    // Even a file that appears between the check and the write is never written over.
    const map = readFileSync(join(out, 'blind-map.json'), 'utf8');
    const race = io({});
    race.io.context = { exists: async () => false };
    expect(await main(['blind', manifest, '--to', 's3://media/blind/', '--out', out], race.io)).toBe(2);
    expect(race.json(race.err)).toMatchObject({ error: 'exists' });
    expect(readFileSync(join(out, 'blind-map.json'), 'utf8')).toBe(map);
  });

  it('ends with 1 for a refusal, with the code and a sentence', async () => {
    const run = io(ENV, () => ({ status: 403, body: { error: 'forbidden', state: '42501' } }));
    expect(await main(['study', 'publish', STUDY], run.io)).toBe(1);
    expect(run.json(run.err)).toEqual({ error: 'forbidden', message: expect.stringContaining('may not') });
    expect(run.out).toEqual([]);
  });

  it('ends with 1 for an answer that failed its check, printed on stdout', async () => {
    const spec = join(folder, 'bad-spec.json');
    writeFileSync(spec, JSON.stringify({ name: 'x', form: { preset: 'nope' } }));
    const run = io(ENV);
    expect(await main(['study', 'validate', spec], run.io)).toBe(1);
    expect(run.json(run.out)).toMatchObject({ ok: false });
  });

  it('ends with 2 for a mistake in the command, and for a view by reviewer', async () => {
    const wrong = io(ENV);
    expect(await main(['study', 'status', STUDY, 'archived'], wrong.io)).toBe(2);
    expect(wrong.json(wrong.err)).toMatchObject({ error: 'usage' });
    const view = io(ENV);
    expect(await main(['results', STUDY, '--by', 'reviewer'], view.io)).toBe(2);
    expect(view.json(view.err)).toMatchObject({ error: 'invalid', message: expect.stringContaining('reviewer') });
  });

  it('ends with 3 when Hakemli cannot be reached or answers what it cannot read', async () => {
    const down = io(ENV, () => 'throw');
    expect(await main(['whoami'], down.io)).toBe(3);
    expect(down.json(down.err)).toMatchObject({ error: 'unavailable' });
    const odd = io(ENV, () => ({ status: 200, body: { data: { org: 'x' } } }));
    expect(await main(['whoami'], odd.io)).toBe(3);
    expect(odd.json(odd.err)).toMatchObject({ error: 'unexpected' });
  });

  it('ends with 3 for anything else, with no detail of it', async () => {
    const manifest = join(folder, 'other.jsonl');
    writeFileSync(manifest, '');
    const run = io({});
    run.io.context = {
      exists: async () => false,
      writeNew: async () => {
        throw new Error(`disk detail ${KEY}`);
      },
    };
    expect(await main(['blind', manifest, '--to', 's3://media/blind/'], run.io)).toBe(3);
    expect(run.json(run.err)).toEqual({ error: 'unavailable', message: expect.any(String) });
    expect(run.err.join('')).not.toContain('disk detail');
  });
});
