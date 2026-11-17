import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { neutralName, newSalt, parseFolder, planBlind, shellQuote, type BlindPlan } from '../blind';

const SALT = 'a'.repeat(64);
const line = (item: unknown) => JSON.stringify(item);
const manifest = (...items: unknown[]) => `${items.map(line).join('\n')}\n`;
const plan = (text: string, options: { to: string; base?: string } = { to: 's3://media/exports/blind/', base: 's3://media/exports/' }) => {
  const made = planBlind(text, { ...options, salt: SALT });
  if ('error' in made) throw new Error(made.error);
  return made;
};
const lines = (made: BlindPlan) => made.manifest.trimEnd().split('\n').map((text) => JSON.parse(text) as Record<string, unknown>);

describe('parseFolder', () => {
  it('reads a folder address, with or without its last slash, or a bucket root', () => {
    expect(parseFolder('s3://media/exports/blind/')).toEqual({ scheme: 's3', bucket: 'media', folder: 'exports/blind/' });
    expect(parseFolder('gs://renders_eu/blind')).toEqual({ scheme: 'gs', bucket: 'renders_eu', folder: 'blind/' });
    expect(parseFolder('s3://media/')).toEqual({ scheme: 's3', bucket: 'media', folder: '' });
    expect(parseFolder('s3://media')).toEqual({ scheme: 's3', bucket: 'media', folder: '' });
  });

  it('refuses what is not a folder in a bucket', () => {
    for (const address of ['https://media.s3.amazonaws.com/x/', 'media/x/', 's3://Media/x/', 's3:///x/', 's3://media/../x/', 's3://media/a//b/', 's3://media/x?y/']) expect(parseFolder(address), address).toBeNull();
  });
});

describe('neutralName', () => {
  it('is an HMAC of the address under the salt, with the extension kept in lower case', () => {
    const address = 's3://media/exports/runs/model-a/p1.MP4';
    expect(neutralName(address, SALT)).toBe(`${createHmac('sha256', SALT).update(address).digest('hex').slice(0, 32)}.mp4`);
    expect(neutralName(address, SALT)).toBe(neutralName(address, SALT));
    expect(neutralName(address, 'b'.repeat(64))).not.toBe(neutralName(address, SALT));
    expect(neutralName('s3://media/exports/runs/model-b/p1.MP4', SALT)).not.toBe(neutralName(address, SALT));
  });

  it('keeps nothing of the old name but a short extension', () => {
    expect(neutralName('s3://media/model-a.v2/p1', SALT)).toMatch(/^[0-9a-f]{32}$/);
    expect(neutralName('s3://media/x/p1.model-a', SALT)).toMatch(/^[0-9a-f]{32}$/);
    expect(neutralName('s3://media/x/p1.verylongextension', SALT)).toMatch(/^[0-9a-f]{32}$/);
    expect(neutralName('s3://media/x/p1.tar.gz', SALT)).toMatch(/^[0-9a-f]{32}\.gz$/);
  });
});

describe('newSalt and shellQuote', () => {
  it('makes a new 32-byte salt each time', () => {
    expect(newSalt()).toMatch(/^[0-9a-f]{64}$/);
    expect(newSalt()).not.toBe(newSalt());
  });

  it('quotes so that a shell expands nothing', () => {
    expect(shellQuote('s3://b/a b/$HOME/`x`')).toBe(`'s3://b/a b/$HOME/\`x\`'`);
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});

describe('planBlind', () => {
  it('renames every output of an item with a variant, relative or addressed, and keeps the rest of the line as written', () => {
    const made = plan(
      manifest(
        { id: 'p1-a', case: 'p1', variant: 'model-a', output: [{ type: 'video', path: 'runs/model-a/p1.mp4' }], inputs: [{ role: 'first_frame', type: 'image', path: 'refs/p1.jpg' }], fields: { family: 'ugc' } },
        { id: 'p1-b', case: 'p1', variant: 'model-b', output: [{ type: 'video', path: 's3://media/exports/runs/model-b/p1.mp4' }, { type: 'text', text: 'caption' }] },
      ),
    );
    const [first, second] = lines(made);
    const a = `s3://media/exports/blind/${neutralName('s3://media/exports/runs/model-a/p1.mp4', SALT)}`;
    const b = `s3://media/exports/blind/${neutralName('s3://media/exports/runs/model-b/p1.mp4', SALT)}`;
    expect(first).toEqual({ id: 'p1-a', case: 'p1', variant: 'model-a', output: [{ type: 'video', path: a }], inputs: [{ role: 'first_frame', type: 'image', path: 'refs/p1.jpg' }], fields: { family: 'ugc' } });
    expect(second).toEqual({ id: 'p1-b', case: 'p1', variant: 'model-b', output: [{ type: 'video', path: b }, { type: 'text', text: 'caption' }] });
    expect(made.copies).toEqual([
      { from: 's3://media/exports/runs/model-a/p1.mp4', to: a },
      { from: 's3://media/exports/runs/model-b/p1.mp4', to: b },
    ]);
    expect(made.map).toEqual({ salt: SALT, files: [{ ...made.copies[0], variant: 'model-a' }, { ...made.copies[1], variant: 'model-b' }] });
    expect(made.items).toBe(2);
    expect(made.problems).toEqual([]);
    // The new manifest says nothing of the variant but in its own `variant` field, which is hidden from reviewers.
    expect(made.manifest.match(/model-[ab]/g)).toEqual(['model-a', 'model-b']);
  });

  it('copies a file used twice once, and gives it one name', () => {
    const shared = { type: 'image', path: 'runs/model-a/shared.png' };
    const made = plan(manifest({ id: 'x1', variant: 'model-a', output: [shared] }, { id: 'x2', variant: 'model-a', output: [shared] }));
    expect(made.copies).toHaveLength(1);
    const [first, second] = lines(made);
    expect(first?.output).toEqual(second?.output);
  });

  it('leaves alone a line without a variant, an empty line, and a line the importer would refuse, which it reports', () => {
    const plain = line({ id: 'plain', output: [{ type: 'video', path: 'runs/model-a/p.mp4' }] });
    const broken = '{"id":"bad","nope":1}';
    const made = plan(`${plain}\n\n${broken}\r\nnot json\n`);
    expect(made.manifest).toBe(`${plain}\n\n${broken}\r\nnot json\n`);
    expect(made.copies).toEqual([]);
    expect(made.items).toBe(1);
    expect(made.problems).toEqual([
      { line: 3, code: 'unknown_key' },
      { line: 4, code: 'json' },
    ]);
  });

  it('keeps and reports a line it cannot rename: relative without a base, or in another cloud', () => {
    const relative = line({ id: 'r', variant: 'model-a', output: [{ type: 'video', path: 'runs/r.mp4' }] });
    const other = line({ id: 'g', variant: 'model-a', output: [{ type: 'video', path: 'gs://renders/r.mp4' }] });
    const made = plan(`${relative}\n${other}\n`, { to: 's3://media/blind/' });
    expect(made.manifest).toBe(`${relative}\n${other}\n`);
    expect(made.problems).toEqual([
      { line: 1, code: 'no_base' },
      { line: 2, code: 'other_cloud' },
    ]);
    expect(made.copies).toEqual([]);
  });

  it('renames a line whole or not at all: a later output it cannot rename leaves the earlier ones and plans no copy', () => {
    const mixed = '{"id": "m", "variant": "model-a", "output": [{"type": "video", "path": "runs/a.mp4"}, {"type": "video", "path": "gs://renders/a.mp4"}]}';
    const made = plan(`${mixed}\n`);
    expect(made.manifest).toBe(`${mixed}\n`);
    expect(made.copies).toEqual([]);
    expect(made.map.files).toEqual([]);
    expect(made.problems).toEqual([{ line: 1, code: 'other_cloud' }]);
  });

  it('copies within Google Cloud Storage with its own tool, and across buckets of one cloud', () => {
    const made = plan(manifest({ id: 'g', variant: 'model-a', output: [{ type: 'audio', path: 'gs://renders/runs/a.wav' }] }), { to: 'gs://renders_blind/' });
    expect(made.copies[0]?.to).toBe(`gs://renders_blind/${neutralName('gs://renders/runs/a.wav', SALT)}`);
    expect(made.script).toContain(`gcloud storage cp 'gs://renders/runs/a.wav' '${made.copies[0]?.to}'`);
  });

  it('writes a script that stops at the first failed copy and quotes every address', () => {
    const made = plan(manifest({ id: 'q', variant: 'model-a', output: [{ type: 'image', path: "runs/it's/a b.png" }] }));
    expect(made.script.split('\n')).toEqual([
      '#!/bin/sh',
      '# Copies each file to its neutral name, in your own bucket, with your own credentials.',
      'set -eu',
      `aws s3 cp 's3://media/exports/runs/it'\\''s/a b.png' '${made.copies[0]?.to}' --only-show-errors`,
      '',
    ]);
  });

  it('refuses a destination or base that is not a folder in a bucket', () => {
    expect(planBlind('', { to: 'https://x/', salt: SALT })).toEqual({ error: 'bad_to' });
    expect(planBlind('', { to: 's3://media/blind/', base: 'exports/', salt: SALT })).toEqual({ error: 'bad_base' });
    expect(plan('', { to: 's3://media/blind/' })).toMatchObject({ manifest: '', copies: [], items: 0 });
  });
});
