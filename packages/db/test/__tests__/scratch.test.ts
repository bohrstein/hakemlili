import { describe, expect, it } from 'vitest';
import { assertLocal, scratchUrl } from '../scratch';

describe('the scratch database', () => {
  it('accepts a test database on this machine', () => {
    for (const url of [scratchUrl(55440), 'postgres://u:p@localhost:5432/db', 'postgres://u@[::1]:5432/db']) {
      expect(() => assertLocal(url), url).not.toThrow();
    }
  });

  it('refuses to run tests against any other host', () => {
    for (const url of ['postgres://postgres:x@db.abcdefghijklmnop.supabase.co:5432/postgres', 'postgres://u@10.0.0.5:5432/db', 'postgres://u@example.com/db']) {
      expect(() => assertLocal(url), url).toThrow(/only against a local database/);
    }
  });
});
