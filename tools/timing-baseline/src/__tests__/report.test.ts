import { describe, expect, it } from 'vitest';
import { People, readExport } from '../exports';
import { PRESETS } from '../presets';
import { renderReport } from '../report';
import { analyse } from '../timing';

const T0 = Date.UTC(2026, 9, 1, 9);
const iso = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

/** A review export of `n` clips by two reviewers, one every `step` seconds, every fifth with a note. */
function reviews(n: number, step: number) {
  return Array.from({ length: n }, (_, i) => ({
    video_id: `v-${i}`,
    status: i % 7 === 0 ? 'failed' : 'generated',
    reviewer: i % 2 ? 'ayse@hubx.test' : 'mehmet@hubx.test',
    verdict: 1,
    focus_points: i % 3 === 0 ? ['hands'] : [],
    notes: i % 5 === 0 ? 'a note' : '',
    updated_at: iso(i * step),
    prompt: 'secret prompt',
    batch: 'codename-batch',
  }));
}

function report(files: { name: string; content: string }[]) {
  const people = new People();
  const read = files.map(({ name, content }) => ({ name, file: readExport(content, name, people) }));
  const decisions = read.flatMap(({ file }) => file.decisions);
  const review = analyse(decisions, 'review');
  const pick = analyse(decisions, 'pick');
  return renderReport({ generatedOn: '2026-11-15', files: read, results: { ...(review ? { review } : {}), ...(pick ? { pick } : {}) } });
}

describe('renderReport', () => {
  it('lists the median, the sample and the method for each measured preset, and the presets with no data', () => {
    const picks = Array.from({ length: 60 }, (_, i) => ({ video_id: `u-${i}`, pick: 'sure', picked_by: 'ayse@hubx.test', picked_at: iso(i * 3) }));
    const text = report([
      { name: 'reviews-2026-11-15.json', content: JSON.stringify(reviews(120, 9)) },
      { name: 'ugc-sure.json', content: JSON.stringify(picks) },
    ]);
    // Each reviewer decides every 18 s (they alternate), every picker every 3 s.
    expect(text).toMatch(/\| `binary` \| Review feed[^|]*\| 18\.0 \| 18\.0-18\.0 \| 118 \| 2 \| 2 \| 18\.0 \|/);
    expect(text).toMatch(/\| `classify` \| UGC picks[^|]*\| 3\.0 \| 3\.0-3\.0 \| 59 \| 1 \| 1 \| 3\.0 \|/);
    expect(text).toContain('## Method');
    expect(text).toContain('| With a note |');
    expect(text).toContain('| A failed attempt (text output) |');
    expect(text).toContain('| `reviews-2026-11-15.json` | review feed | `updated_at` | 120 | 0 | Yes |');
    const noData = text.slice(text.indexOf('## Presets with no data'));
    for (const preset of PRESETS.filter((p) => p !== 'binary' && p !== 'classify')) expect(noData).toContain(`- \`${preset}\``);
    expect(noData).not.toContain('- `binary`');
    expect(noData).toContain('- `tags`: only together with a verdict');
  });

  it('never writes a person, a prompt or a batch name', () => {
    const text = report([{ name: 'reviews.json', content: JSON.stringify(reviews(50, 10)) }]);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+|ayse|mehmet|secret prompt|codename/);
  });

  it('marks a result with fewer than 30 gaps as too few, not as a baseline', () => {
    const text = report([{ name: 'reviews.json', content: JSON.stringify(reviews(10, 10)) }]);
    expect(text).toMatch(/\| `binary` \| [^|]+ \| [\d.]+ \(too few\) \|/);
    expect(text).toContain('Fewer than 30 gaps: listed, not a baseline.');
  });

  it('says plainly when no export was given', () => {
    const text = renderReport({ generatedOn: '2026-11-15', files: [], results: {} });
    expect(text).toContain('No export was given');
    expect(text).toContain('- `binary`');
  });
});
