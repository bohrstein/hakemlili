import { describe, expect, it } from 'vitest';
import { ConnectorError } from '../errors';
import { createStaticDevSource } from '../staticDevSource';
import { ACCESS_KEY, connection, expectClean, rejection, SECRET } from './fixtures';

const make = (allowed: string[] = ['conn-1']) => createStaticDevSource({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET, allowedConnectionIds: allowed });

describe('static-dev source', () => {
  it('serves a connection on its allow-list with the static key and no expiry', async () => {
    const credentials = await make().credentialsFor(connection({ id: 'conn-1' }));
    expect(credentials).toEqual({ accessKeyId: ACCESS_KEY, secretAccessKey: SECRET });
  });

  it('refuses every connection outside the allow-list with a named error', async () => {
    // A foreign organization that typed our bucket's name into its own connection must not be served our key.
    const error = await rejection(make().credentialsFor(connection({ id: 'someone-elses', bucket: 'example-bucket' })));
    expectClean(error);
    expect(error.code).toBe('source_refused');
    expect(error.detail).toBe('NotInAllowList');
  });

  it('refuses to be built without an allow-list or without a key', () => {
    expect(() => make([])).toThrow(ConnectorError);
    expect(() => createStaticDevSource({ accessKeyId: '', secretAccessKey: SECRET, allowedConnectionIds: ['a'] })).toThrow(ConnectorError);
    expect(() => createStaticDevSource({ accessKeyId: ACCESS_KEY, secretAccessKey: '', allowedConnectionIds: ['a'] })).toThrow(ConnectorError);
  });
});
