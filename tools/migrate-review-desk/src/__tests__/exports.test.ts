import { describe, expect, it } from 'vitest';
import { readFile, readList } from '../exports';

describe('readList', () => {
  it('reads the old focus points as an array, JSON text or a Postgres array literal', () => {
    expect(readList(['hands', ' '])).toEqual(['hands']);
    expect(readList('["hands","physics"]')).toEqual(['hands', 'physics']);
    expect(readList('{hands,"bad physics","say \\"hi\\""}')).toEqual(['hands', 'bad physics', 'say "hi"']);
    expect(readList('{}')).toEqual([]);
    expect(readList('')).toEqual([]);
    expect(readList(null)).toEqual([]);
  });
});

describe('readFile', () => {
  it('reads the review export, as JSON or CSV, lower-casing the reviewer and keeping both times', () => {
    const json = readFile(
      JSON.stringify([
        { video_id: 'v-1', reviewer: 'Ayse@hubx.test', verdict: 1, focus_points: ['hands'], notes: '', status: 'generated', created_at: '2026-10-01T09:00:00+00:00', updated_at: '2026-10-01T09:05:00+00:00' },
        { video_id: 'v-2', reviewer: 'ayse@hubx.test', verdict: null, focus_points: [], notes: 'later', status: 'failed', updated_at: '2026-10-02T09:00:00+00:00' },
        { video_id: 'v-3', reviewer: 'ayse@hubx.test', verdict: 2, updated_at: '2026-10-02T09:00:00+00:00' },
        { video_id: '', reviewer: 'ayse@hubx.test', verdict: 1, updated_at: '2026-10-02T09:00:00+00:00' },
      ]),
      'reviews.json',
    );
    expect(json.kind).toBe('reviews');
    expect(json.skipped).toBe(2);
    expect(json.rows).toEqual([
      { item: 'v-1', reviewer: 'ayse@hubx.test', verdict: 1, focus: ['hands'], notes: '', failed: false, createdAt: Date.UTC(2026, 9, 1, 9), updatedAt: Date.UTC(2026, 9, 1, 9, 5) },
      { item: 'v-2', reviewer: 'ayse@hubx.test', verdict: null, focus: [], notes: 'later', failed: true, createdAt: Date.UTC(2026, 9, 2, 9), updatedAt: Date.UTC(2026, 9, 2, 9) },
    ]);
    const csv = readFile('video_id,reviewer,verdict,focus_points,notes,status,updated_at\nv-1,a@hubx.test,-1,"{hands,physics}","bulanık, kötü",generated,2026-10-01 09:00:00+00\n', 'reviews.csv');
    expect(csv.rows).toMatchObject([{ item: 'v-1', verdict: -1, focus: ['hands', 'physics'], notes: 'bulanık, kötü' }]);
  });

  it('reads the pick export and both group exports by their columns', () => {
    const picks = readFile(JSON.stringify([{ video_id: 'u-1', pick: 'sure', picked_by: 'Mehmet@hubx.test', picked_at: '2026-10-03T10:00:00Z' }, { video_id: 'u-2', pick: 'great', picked_by: 'x', picked_at: '2026-10-03T10:00:00Z' }]), 'picks.json');
    expect(picks).toEqual({ kind: 'picks', rows: [{ item: 'u-1', pick: 'sure', by: 'mehmet@hubx.test', at: Date.UTC(2026, 9, 3, 10) }], skipped: 1 });
    expect(readFile('letter,position,video_id\nA,1,v-1\nb,2,v-2\n?,1,v-3\n', 'groups.csv')).toEqual({ kind: 'groups', letters: true, skipped: 1, rows: [{ group: 1, position: 1, item: 'v-1' }, { group: 2, position: 2, item: 'v-2' }] });
    expect(readFile('number,position,video_id\n3,1,u-1\n', 'ugc-groups.csv')).toEqual({ kind: 'groups', letters: false, skipped: 0, rows: [{ group: 3, position: 1, item: 'u-1' }] });
  });

  it('refuses a file it does not know', () => {
    expect(() => readFile('a,b\n1,2\n', 'other.csv')).toThrow(/not a review, pick or group export/);
    expect(() => readFile('{}', 'object.json')).toThrow(/JSON array/);
    expect(() => readFile('', 'notes.txt')).toThrow(/\.json or \.csv/);
  });
});
