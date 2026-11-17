import { describe, expect, it } from 'vitest';
import * as core from '../index';

describe('core', () => {
  it('names the product in one place', () => {
    expect(core.PRODUCT_NAME).toBe('Hakemli');
  });

  it('exports the pure modules from the entry point', () => {
    for (const name of ['fnv1a', 'dealGroups', 'countCells', 'normalizeTag', 'toCsv', 'isValidStorageKey', 'parseFilters']) {
      expect(typeof (core as Record<string, unknown>)[name]).toBe('function');
    }
  });

  it('keeps the Node-only functions out of the entry point', () => {
    for (const name of ['seal', 'open', 'newToken', 'hashToken', 'isTokenShape']) {
      expect(name in core).toBe(false);
    }
  });
});
