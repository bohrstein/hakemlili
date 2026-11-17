import { describe, expect, it } from 'vitest';
import { getConnection, listConnections, mediaGrant, recordCheck, removeConnection, saveConnection } from '../connections';
import type { RpcClient } from '../rpc';

const ORG = '11111111-1111-4111-8111-111111111111';
const ID = '33333333-3333-4333-8333-333333333333';

function client(answer: { data?: unknown; code?: string }) {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  const rpc: RpcClient['rpc'] = async (fn, args) => {
    calls.push({ fn, args });
    return answer.code ? { data: null, error: { code: answer.code } } : { data: answer.data, error: null };
  };
  return { rpc, calls };
}

const ROW = {
  id: ID,
  provider: 's3',
  name: 'Videos',
  bucket: 'example-bucket',
  region: 'eu-central-1',
  prefix: 'exports/2026',
  role_arn: null,
  external_id: 'hk_0123456789abcdef0123456789abcdef',
  last_check: { ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials', 'list'], skipped: [] },
  checked_at: '2026-11-15T09:00:00+00:00',
  created_at: '2026-11-15T08:00:00+00:00',
};

describe('reads', () => {
  it('lists connections in the names the interface uses', async () => {
    const c = client({ data: [ROW] });
    const [connection] = await listConnections(c, ORG);
    expect(connection).toEqual({
      id: ID,
      provider: 's3',
      name: 'Videos',
      bucket: 'example-bucket',
      region: 'eu-central-1',
      prefix: 'exports/2026',
      roleArn: null,
      externalId: 'hk_0123456789abcdef0123456789abcdef',
      lastCheck: { ok: false, failed: 'cors', code: 'cors_missing', passed: ['credentials', 'list'], skipped: [] },
      checkedAt: '2026-11-15T09:00:00+00:00',
      createdAt: '2026-11-15T08:00:00+00:00',
    });
    expect(c.calls).toEqual([{ fn: 'console_connections', args: { p_org: ORG } }]);
  });

  it('gives one connection with its organization, or null when it cannot be seen', async () => {
    expect((await getConnection(client({ data: [{ ...ROW, org_id: ORG }] }), ID))?.orgId).toBe(ORG);
    expect(await getConnection(client({ data: [] }), ID)).toBeNull();
  });

  it('refuses a check result it does not know', async () => {
    await expect(listConnections(client({ data: [{ ...ROW, last_check: { ok: false, failed: 'teleport' } }] }), ORG)).rejects.toMatchObject({ code: 'unexpected' });
  });
});

describe('writes', () => {
  it('saves a new connection and an existing one through the same function', async () => {
    const c = client({ data: ID });
    expect(await saveConnection(c, ORG, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null })).toBe(ID);
    await saveConnection(c, ORG, { id: ID, name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: 'arn:aws:iam::123456789012:role/hakemli-reader' });
    expect(c.calls.map((call) => call.args)).toEqual([
      { p_org: ORG, p_id: null, p_provider: 's3', p_name: 'Videos', p_bucket: 'example-bucket', p_region: 'eu-central-1', p_prefix: 'exports', p_role_arn: null },
      { p_org: ORG, p_id: ID, p_provider: 's3', p_name: 'Videos', p_bucket: 'example-bucket', p_region: 'eu-central-1', p_prefix: 'exports', p_role_arn: 'arn:aws:iam::123456789012:role/hakemli-reader' },
    ]);
  });

  it('saves a Google Cloud Storage connection with its cloud and no region (D-041)', async () => {
    const c = client({ data: ID });
    await saveConnection(c, ORG, { provider: 'gcs', name: 'Renders', bucket: 'example_renders', region: null, prefix: 'renders', roleArn: null });
    expect(c.calls[0]?.args).toEqual({ p_org: ORG, p_id: null, p_provider: 'gcs', p_name: 'Renders', p_bucket: 'example_renders', p_region: null, p_prefix: 'renders', p_role_arn: null });
  });

  it('reads a broken field as invalid and a taken name as a conflict', async () => {
    const input = { name: 'x', bucket: 'Bad_Bucket', region: 'eu-central-1', prefix: 'x', roleArn: null };
    await expect(saveConnection(client({ code: '23514' }), ORG, input)).rejects.toMatchObject({ code: 'invalid' });
    await expect(saveConnection(client({ code: '23505' }), ORG, input)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('records a check and removes a connection', async () => {
    const c = client({ data: null });
    await recordCheck(c, ID, { ok: true, passed: ['credentials'], skipped: [] });
    await removeConnection(c, ID);
    expect(c.calls).toEqual([
      { fn: 'console_connection_checked', args: { p_id: ID, p_result: { ok: true, passed: ['credentials'], skipped: [] } } },
      { fn: 'console_connection_remove', args: { p_id: ID } },
    ]);
  });
});

describe('mediaGrant', () => {
  it('returns the connection to sign with and the keys that passed', async () => {
    const c = client({ data: { connection: { id: ID, provider: 's3', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', role_arn: null, external_id: 'hk_x0123456789abcdef' }, keys: ['exports/a.png'] } });
    expect(await mediaGrant(c, ID, ['exports/a.png', 'other/b.png'])).toEqual({
      connection: { id: ID, provider: 's3', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null, externalId: 'hk_x0123456789abcdef' },
      keys: ['exports/a.png'],
    });
    expect(c.calls).toEqual([{ fn: 'console_media_grant', args: { p_connection: ID, p_keys: ['exports/a.png', 'other/b.png'] } }]);
  });

  it('is null when the connection cannot be seen', async () => {
    expect(await mediaGrant(client({ data: null }), ID, ['exports/a.png'])).toBeNull();
  });
});
