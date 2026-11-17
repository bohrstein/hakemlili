import { describe, expect, it } from 'vitest';
import { hashToken, newToken } from '@hakemli/core/node';
import { getConnection, listConnections, mediaGrant, recordCheck, saveConnection } from '../../src/connections';
import { beginImport, createDataset, listImportProblems, listItems } from '../../src/datasets';
import { runImport } from '../../src/importer';
import { createShareLink, openShared, publishReport, sharedMedia } from '../../src/reports';
import { DbError } from '../../src/rpc';
import { inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const code = async (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

type World = { org: string; editor: Person; s3: string; gcs: string };

/** An organization with an S3 connection and a Google Cloud Storage one, saved as the console saves them. */
async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  await t.as(editor);
  const s3 = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const gcs = await saveConnection(t.rpc, org, { provider: 'gcs', name: 'Renders', bucket: 'example_renders', region: null, prefix: 'renders', roleArn: null });
  return { org, editor, s3, gcs };
}

const gcsInput = (over: Record<string, unknown> = {}) => ({ provider: 'gcs' as const, name: 'Another', bucket: 'example_renders', region: null, prefix: 'other', roleArn: null, ...over });

describe('a Google Cloud Storage connection', () => {
  it('keeps its cloud, a bucket by Google\'s names and a folder, with no region and no role', () =>
    inTx(async (t) => {
      const w = await world(t);
      const listed = await listConnections(t.rpc, w.org);
      expect(listed.map((c) => [c.name, c.provider, c.bucket, c.region, c.prefix])).toEqual([
        ['Renders', 'gcs', 'example_renders', null, 'renders'],
        ['Videos', 's3', 'example-bucket', 'eu-central-1', 'exports'],
      ]);
      expect(await getConnection(t.rpc, w.gcs)).toMatchObject({ provider: 'gcs', region: null, externalId: expect.stringMatching(/^hk_[0-9a-f]{32}$/) });
      // A region sent along is not kept: Google's links name the bucket alone.
      const other = await saveConnection(t.rpc, w.org, gcsInput({ region: 'eu-central-1' }));
      expect((await getConnection(t.rpc, other))?.region).toBeNull();
    }));

  it('refuses a role, a name Google reserves, S3\'s rules broken by an S3 connection, and an unknown cloud', () =>
    inTx(async (t) => {
      const w = await world(t);
      expect(await code(saveConnection(t.rpc, w.org, gcsInput({ roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' })))).toBe('invalid');
      for (const bucket of ['goog-renders', 'my-google-bucket', 'ab', '_renders', 'a..b', '192.168.1.1']) expect(await code(saveConnection(t.rpc, w.org, gcsInput({ bucket }))), bucket).toBe('invalid');
      expect(await code(saveConnection(t.rpc, w.org, { name: 'S3 underscore', bucket: 'example_renders', region: 'eu-central-1', prefix: 'x', roleArn: null }))).toBe('invalid');
      expect(await code(saveConnection(t.rpc, w.org, { name: 'S3 no region', bucket: 'example-bucket', region: '', prefix: 'x', roleArn: null }))).toBe('invalid');
      expect(await code(saveConnection(t.rpc, w.org, { provider: 'azure' as never, name: 'Azure', bucket: 'example', region: null, prefix: 'x', roleArn: null }))).toBe('invalid');
      await t.admin();
      expect(await t.errorOf(`update public.connections set region = 'eu-central-1' where id = $1`, [w.gcs])).toBe('23514');
      expect(await t.errorOf(`update public.connections set region = null where id = $1`, [w.s3])).toBe('23514');
    }));

  it('stays in its cloud: saving it as S3 is refused, and so the other way', () =>
    inTx(async (t) => {
      const w = await world(t);
      expect(await code(saveConnection(t.rpc, w.org, { id: w.gcs, provider: 's3', name: 'Renders', bucket: 'example-renders', region: 'eu-central-1', prefix: 'renders', roleArn: null }))).toBe('invalid');
      expect(await code(saveConnection(t.rpc, w.org, { ...gcsInput(), id: w.s3, name: 'Videos' }))).toBe('invalid');
      // Refused as a change of cloud, before any rule of the row is tried.
      expect(await t.errorOf(`select public.console_connection_save($1, $2, 'Renders', 'example_renders', null, 'renders', null, 's3')`, [w.org, w.gcs])).toBe('22023');
      expect(await code(saveConnection(t.rpc, w.org, { ...gcsInput(), id: w.gcs, name: 'Renders v2' }))).toBeNull();
      expect((await getConnection(t.rpc, w.gcs))?.name).toBe('Renders v2');
    }));

  it('records the ownership step of its check, and its failure', () =>
    inTx(async (t) => {
      const w = await world(t);
      await recordCheck(t.rpc, w.gcs, { ok: false, failed: 'ownership', code: 'ownership_missing', passed: ['credentials'], skipped: [] });
      expect((await getConnection(t.rpc, w.gcs))?.lastCheck).toEqual({ ok: false, failed: 'ownership', code: 'ownership_missing', passed: ['credentials'], skipped: [] });
      await recordCheck(t.rpc, w.gcs, { ok: true, passed: ['credentials', 'ownership', 'list'], skipped: [] });
      expect((await getConnection(t.rpc, w.gcs))?.lastCheck?.passed).toEqual(['credentials', 'ownership', 'list']);
    }));
});

describe('signing with a connection names its cloud', () => {
  it('in the console\'s grant, and in a share link\'s', () =>
    inTx(async (t) => {
      const w = await world(t);
      expect(await mediaGrant(t.rpc, w.gcs, ['renders/a.mp4', 'exports/a.mp4'])).toMatchObject({ connection: { id: w.gcs, provider: 'gcs', bucket: 'example_renders', region: null }, keys: ['renders/a.mp4'] });
      expect(await mediaGrant(t.rpc, w.s3, ['exports/a.mp4'])).toMatchObject({ connection: { provider: 's3', region: 'eu-central-1' } });

      const report = await publishReport(t.rpc, w.org, { slug: 'kasim', title: 'Kasım', sealed: 'c2VhbGVk', scriptHashes: [`sha256-${'A'.repeat(43)}=`], sizeBytes: 1200, connectionId: w.gcs, keys: ['renders/a.mp4'] });
      const token = newToken();
      await createShareLink(t.rpc, report, { tokenHash: hashToken(token), recipient: 'Ayşe', days: 30 });
      await t.anon();
      expect((await openShared(t.rpc, token))?.buckets).toEqual([{ provider: 'gcs', bucket: 'example_renders', region: null }]);
      expect(await sharedMedia(t.rpc, token, 'renders/a.mp4')).toMatchObject({ id: w.gcs, provider: 'gcs', region: null });
    }));
});

describe('a dataset with files in S3 and Google Cloud Storage', () => {
  it('takes a gs:// address into the Google Cloud Storage connection that covers it, and not an s3:// one of the same bucket', () =>
    inTx(async (t) => {
      const w = await world(t);
      const dataset = await createDataset(t.rpc, w.org, w.s3, 'Videos');
      const bytes = manifest([
        { id: 'c1-a', case: 'c1', variant: 'model-a', output: [{ type: 'video', path: 'clips/c1.mp4' }] },
        { id: 'c1-b', case: 'c1', variant: 'model-b', output: [{ type: 'video', path: 'gs://example_renders/renders/c1.mp4' }] },
        { id: 'c2-b', case: 'c2', variant: 'model-b', output: [{ type: 'video', path: 's3://example_renders/renders/c2.mp4' }] },
      ]);
      const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
      await runImport(t.rpc, id, read(bytes));
      expect((await listImportProblems(t.rpc, id)).map((p) => [p.line, p.code])).toEqual([[3, 'no_source']]);
      expect((await listItems(t.rpc, dataset)).map((item) => [item.id, item.parts[0]?.storageKey, item.parts[0]?.source])).toEqual([
        ['c1-a', 'exports/clips/c1.mp4', w.s3],
        ['c1-b', 'renders/c1.mp4', w.gcs],
      ]);
    }));
});
