import { describe, expect, it } from 'vitest';
import { People, chooseDecisions, readExport } from '../exports';

const review = (over: Record<string, unknown> = {}) => ({
  video_id: 'v-1',
  status: 'generated',
  reviewer: 'ayse@hubx.test',
  verdict: 1,
  focus_points: [],
  notes: '',
  updated_at: '2026-10-01T09:00:00.123456+00:00',
  prompt: 'A long prompt that must not be kept',
  video_key: 'runs/x/v-1.mp4',
  batch: 'batch-name',
  ...over,
});

describe('readExport', () => {
  it('reads the review export by its columns, keeping only who, which clip, when, and what was done', () => {
    const people = new People();
    const rows = [review(), review({ video_id: 'v-2', focus_points: ['hands'] }), review({ video_id: 'v-3', notes: 'blurry', status: 'failed' })];
    const file = readExport(JSON.stringify(rows), 'reviews-2026-11-15.json', people);
    expect(file).toMatchObject({ form: 'review', timeField: 'updated_at', rows: 3, skipped: 0 });
    expect(file.decisions.map((d) => [d.item, d.work, d.clip])).toEqual([
      ['v-1', 'verdict', 'generated'],
      ['v-2', 'tags', 'generated'],
      ['v-3', 'note', 'failed'],
    ]);
    expect(JSON.stringify(file)).not.toMatch(/ayse|prompt|runs\/x|batch-name/);
  });

  it('prefers the first save when the export has it', () => {
    const file = readExport(JSON.stringify([review({ created_at: '2026-10-01T08:59:00+00:00' })]), 'reviews.json', new People());
    expect(file.timeField).toBe('created_at');
    expect(file.decisions[0]?.at).toBe(Date.UTC(2026, 9, 1, 8, 59));
  });

  it('reads a pick export, and the same address as the same person in every file', () => {
    const people = new People();
    const reviews = readExport(JSON.stringify([review()]), 'reviews.json', people);
    const picks = readExport(
      'video_id,pick,picked_by,picked_at,prompt\nv-9,sure,AYSE@hubx.test,2026-10-02 10:00:00+00,"a, prompt"\nv-10,no,mehmet@hubx.test,2026-10-02 10:00:05+00,x\n',
      'ugc-sure.csv',
      people,
    );
    expect(picks).toMatchObject({ form: 'pick', timeField: 'picked_at', rows: 2, skipped: 0 });
    expect(picks.decisions.map((d) => d.person)).toEqual([reviews.decisions[0]?.person, 2]);
  });

  it('counts the rows it cannot use instead of guessing', () => {
    const rows = [review(), review({ reviewer: '' }), review({ updated_at: '2026-10-01 09:00:00' }), review({ video_id: null })];
    expect(readExport(JSON.stringify(rows), 'r.json', new People())).toMatchObject({ rows: 4, skipped: 3 });
  });

  it('reads focus points as Postgres writes them in a CSV', () => {
    const csv = 'video_id,reviewer,focus_points,notes,updated_at\nv-1,a@x.test,{},,2026-10-01 09:00:00+00\nv-2,a@x.test,"{hands,face}",,2026-10-01 09:00:20+00\n';
    expect(readExport(csv, 'r.csv', new People()).decisions.map((d) => d.work)).toEqual(['verdict', 'tags']);
  });

  it('refuses a file that is neither export', () => {
    expect(() => readExport('[{"a":1}]', 'other.json', new People())).toThrow(/not a review or pick export/);
    expect(() => readExport('{"rows":[]}', 'other.json', new People())).toThrow(/JSON array/);
    expect(() => readExport('a', 'other.txt', new People())).toThrow(/\.json or \.csv/);
  });
});

describe('chooseDecisions', () => {
  it('counts each review once when both the app\'s export and the first-save query are given', () => {
    const people = new People();
    const last = readExport(JSON.stringify([review()]), 'reviews.json', people);
    const first = readExport(JSON.stringify([review({ created_at: '2026-10-01T08:59:00+00:00' })]), 'first-saves.csv.json', people);
    const picks = readExport(JSON.stringify([{ video_id: 'u', pick: 'no', picked_by: 'x@hubx.test', picked_at: '2026-10-01T09:00:00Z' }]), 'ugc-no.json', people);
    const chosen = chooseDecisions([
      { name: 'reviews.json', file: last },
      { name: 'first-saves.csv.json', file: first },
      { name: 'ugc-no.json', file: picks },
    ]);
    expect(chosen.unused).toEqual(['reviews.json']);
    expect(chosen.decisions.map((d) => [d.form, d.at])).toEqual([
      ['review', Date.UTC(2026, 9, 1, 8, 59)],
      ['pick', Date.UTC(2026, 9, 1, 9)],
    ]);
  });

  it('uses every file when there is no first-save export', () => {
    const file = readExport(JSON.stringify([review()]), 'reviews.json', new People());
    expect(chooseDecisions([{ name: 'reviews.json', file }])).toMatchObject({ unused: [] });
  });
});
