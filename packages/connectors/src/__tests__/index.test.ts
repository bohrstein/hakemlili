import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import manifest from '../../package.json';
import { PACKAGE_NAME } from '../index';

describe('connectors', () => {
  it('is importable under the name in its package.json', () => {
    expect(PACKAGE_NAME).toBe(manifest.name);
  });

  it('keeps the server-only guard as the first statement of its entry point', () => {
    const source = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');
    expect(source.trimStart().startsWith("import 'server-only';")).toBe(true);
  });
});
