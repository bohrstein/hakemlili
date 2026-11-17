import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_FILE } from '@hakemli/core';

describe('the customer template', () => {
  it('is served exactly as infra/ holds it, under the name the setup command uses', () => {
    const source = readFileSync(fileURLToPath(new URL('../../../../infra/customer-role.cfn.yaml', import.meta.url)), 'utf8');
    const served = readFileSync(fileURLToPath(new URL(`../../public/connect/${TEMPLATE_FILE}`, import.meta.url)), 'utf8');
    expect(served).toBe(source);
  });
});
