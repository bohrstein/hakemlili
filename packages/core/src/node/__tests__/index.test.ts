import { describe, expect, it } from 'vitest';
import * as node from '../index';

describe('core/node entry', () => {
  it('exposes the vault and the token functions', () => {
    for (const name of ['seal', 'open', 'newToken', 'isTokenShape', 'hashToken']) {
      expect(typeof (node as Record<string, unknown>)[name]).toBe('function');
    }
  });
});
