import { describe, expect, it } from 'vitest';
import manifest from '../../package.json';
import { PACKAGE_NAME } from '../index';

describe('forms', () => {
  it('is importable under the name in its package.json', () => {
    expect(PACKAGE_NAME).toBe(manifest.name);
  });
});
