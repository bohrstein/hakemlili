import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MEASURED_BY, PARTLY, PRESETS } from '../presets';

describe('PRESETS', () => {
  it('is the table of presets in docs/product/forms.md, in order', () => {
    const forms = readFileSync(resolve(__dirname, '../../../../docs/product/forms.md'), 'utf8');
    const table = forms.slice(forms.indexOf('## Presets'), forms.indexOf('\n## ', forms.indexOf('## Presets') + 1));
    // The rows of the preset table end with their phase (a later phase's row that is built says so); other tables in the section do not.
    const keys = [...table.matchAll(/^\| `([a-z_]+)` \|.*\| (?:1a|2|3)(?: \(built\))? \|$/gm)].map((match) => match[1]);
    expect(keys).toEqual([...PRESETS]);
  });

  it('maps each old screen to a preset of the list, and names only presets of the list as partly measured', () => {
    for (const { preset } of Object.values(MEASURED_BY)) expect(PRESETS).toContain(preset);
    for (const preset of Object.keys(PARTLY)) expect(PRESETS).toContain(preset);
  });
});
