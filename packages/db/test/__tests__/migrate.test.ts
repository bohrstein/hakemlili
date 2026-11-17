import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { listMigrations } from '../migrate';

const made: string[] = [];
function folder(...names: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'hakemli-migrations-'));
  made.push(dir);
  for (const name of names) writeFileSync(join(dir, name), '-- empty\n');
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('listMigrations', () => {
  it('returns the files in the order they apply and ignores what is not SQL', () => {
    expect(listMigrations(folder('0002_data.sql', '0001_tenancy.sql', 'README.md'))).toEqual(['0001_tenancy.sql', '0002_data.sql']);
  });

  it('refuses a gap, a repeated number and a malformed name', () => {
    expect(() => listMigrations(folder('0001_a.sql', '0003_c.sql'))).toThrow(/should be number 0002/);
    expect(() => listMigrations(folder('0001_a.sql', '0001_b.sql'))).toThrow(/should be number 0002/);
    expect(() => listMigrations(folder('1_a.sql'))).toThrow(/not named NNNN_what\.sql/);
    expect(() => listMigrations(folder('0001-Tenancy.sql'))).toThrow(/not named NNNN_what\.sql/);
  });
});
