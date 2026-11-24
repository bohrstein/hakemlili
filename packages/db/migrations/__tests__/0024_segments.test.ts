import { CONSENT_KINDS, CURRENT_CONSENTS, ageBand, validateSpec, withPanelTerms } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { publishStudy, saveStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const INVALID = '22023';
const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const ITEMS = Array.from({ length: 2 }, (_, i) => ({ id: `x-${i}`, output: [{ type: 'image', path: `img/${i}.png` }] }));
const SINGLE = { name: 'Görseller', dataset: 'images', slice: {}, form: { preset: 'binary', questions: [{}, { type: 'text', key: 'note', label: 'Not' }] } };

type World = { org: string; editor: Person; viewer: Person; panel: string; code: string };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Images', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Images');
  const bytes = manifest(ITEMS);
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  const panel = await t.value<{ slug: string; id: string }>(`select public.console_panel_create($1, 'İzmir', 'code')`, [org]);
  const code = await t.value<string>(`select public.console_panel_invite_create($1, null, null) ->> 'code'`, [panel.id]);
  return { org, editor, viewer, panel: panel.slug, code };
}

async function reviewer(t: Tx, w: World, email: string, profile: { year: number; gender: string; city?: string }): Promise<Person> {
  await t.admin();
  await t.setting('reviewer_signup', 'open');
  const person = await t.signUpReviewer(email);
  await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
  await t.as(person);
  for (const kind of CONSENT_KINDS) await t.rows(`select public.reviewer_consent_accept($1, $2)`, [kind, CURRENT_CONSENTS[kind]]);
  await t.rows(`select public.reviewer_profile_save($1, $2, $3, 'bachelor', 'design')`, [profile.year, profile.gender, profile.city ?? '35']);
  await t.rows(`select public.reviewer_panel_join($1)`, [w.code]);
  return person;
}

async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<string> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: withPanelTerms(spec, checked.form), form: checked.form });
  await publishStudy(t.rpc, study);
  return study;
}

/** Each person answers the first task the queue gives them. */
async function answerOnce(t: Tx, people: Person[], study: string, verdict = 'good') {
  for (const person of people) {
    await t.as(person);
    const queue = await deskQueue(t.rpc, study);
    await submitAnswers(t.rpc, queue[0]!.task, { verdict, note: 'kısa bir not' });
  }
}

type Insight = { rows: { group: Record<string, unknown>; n: number; counts?: Record<string, number>; entries?: { reviewer: string | null }[] }[]; hidden: number };
const insight = (t: Tx, query: Record<string, unknown>) => t.value<Insight>(`select public.console_insight($1::jsonb)`, [JSON.stringify(query)]);

describe('the age range', () => {
  it('is core\'s, for every year a person may give and on either side of a birthday year', () =>
    inTx(async (t) => {
      for (const at of ['2026-11-24T10:00:00Z', '2027-01-01T00:00:00Z', '2026-12-31T23:59:59Z']) {
        const years = Array.from({ length: 100 }, (_, i) => 1920 + i);
        const sql = await t.rows<{ y: number; band: string | null }>(`select y, private.age_band(y, $1::timestamptz) as band from unnest($2::int[]) y`, [at, years]);
        expect(sql.map((r) => r.band), at).toEqual(years.map((y) => ageBand(y, new Date(at))));
      }
    }));
});

describe('an answer\'s segment', () => {
  it('is copied from the person when they answer: a reviewer\'s bands, a member as a member', () =>
    inTx(async (t) => {
      const w = await world(t);
      const panelStudy = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 3 });
      const internal = await publish(t, w, { ...SINGLE, name: 'İç' });
      const ayse = await reviewer(t, w, 'ayse@example.com', { year: 1990, gender: 'female', city: '06' });
      await answerOnce(t, [ayse], panelStudy);
      await answerOnce(t, [w.viewer], internal);
      await t.admin();
      const rows = await t.rows(`select participant, age, gender, city, education, occupation from public.response_segments order by participant desc`);
      expect(rows).toEqual([
        { participant: 'reviewer', age: ageBand(1990, new Date()), gender: 'female', city: '06', education: 'bachelor', occupation: 'design' },
        { participant: 'member', age: null, gender: null, city: null, education: null, occupation: null },
      ]);
    }));

  it('keeps the past when a profile changes, and loses its bands when the consent to the profile goes', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 3 });
      const ayse = await reviewer(t, w, 'ayse@example.com', { year: 1990, gender: 'female' });
      await answerOnce(t, [ayse], study);
      await t.rows(`select public.reviewer_profile_save(1990, 'male', '35', 'bachelor', 'design')`);
      await t.admin();
      expect(await t.value(`select gender from public.response_segments`)).toBe('female');
      await t.as(ayse);
      await t.rows(`select public.reviewer_consent_withdraw('demographics')`);
      await t.admin();
      expect(await t.rows(`select participant, age, gender from public.response_segments`)).toEqual([{ participant: 'reviewer', age: null, gender: null }]);
    }));

  it('is read by no client: not the organization, not the person', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 3 });
      const ayse = await reviewer(t, w, 'ayse@example.com', { year: 1990, gender: 'female' });
      await answerOnce(t, [ayse], study);
      for (const person of [ayse, w.editor]) {
        await t.as(person);
        expect(await t.count('public.response_segments')).toBe(0);
      }
      await t.anon();
      expect(await t.errorOf(`select * from public.response_segments`)).toBe(DENIED);
      expect(await t.errorOf(`update public.response_segments set gender = 'male'`)).toBe(DENIED);
    }));
});

describe('results by segment', () => {
  /** Six reviewers on a panel study: five women and a man; four born in 1990, two in 2000. */
  async function six(t: Tx) {
    const w = await world(t);
    const study = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 6 });
    const people: Person[] = [];
    for (const [i, gender] of ['female', 'female', 'female', 'female', 'female', 'male'].entries()) {
      people.push(await reviewer(t, w, `r${i}@example.com`, { year: i < 4 ? 1990 : 2000, gender }));
    }
    await answerOnce(t, people, study);
    await t.as(w.viewer);
    return { w, study, people };
  }

  it('show a group of five people or more, and leave a smaller one out, saying how many were left out', () =>
    inTx(async (t) => {
      const { study } = await six(t);
      const byGender = await insight(t, { study, question: 'verdict', measure: 'share', by: ['segment:gender'] });
      expect(byGender.rows.map((r) => r.group)).toEqual([{ 'segment:gender': 'female' }]);
      expect(byGender.rows[0]?.n).toBe(5);
      expect(byGender.hidden).toBe(1);
      // Four and two: both below five, so nothing is shown.
      const byAge = await insight(t, { study, question: 'verdict', measure: 'share', by: ['segment:age'] });
      expect(byAge.rows).toEqual([]);
      expect(byAge.hidden).toBe(2);
      // Everyone together is six people.
      const all = await insight(t, { study, question: 'verdict', measure: 'share', by: ['segment:participant'] });
      expect(all.rows).toEqual([expect.objectContaining({ group: { 'segment:participant': 'reviewer' }, n: 6 })]);
      expect(all.hidden).toBe(0);
    }));

  it('cannot single out fewer than five people with a filter, or with two dimensions', () =>
    inTx(async (t) => {
      const { study } = await six(t);
      const oneMan = await insight(t, { study, question: 'verdict', measure: 'share', filters: { 'segment:gender': ['male'] } });
      expect(oneMan.rows).toEqual([]);
      expect(oneMan.hidden).toBe(1);
      const crossed = await insight(t, { study, question: 'verdict', measure: 'share', by: ['segment:gender', 'segment:age'] });
      expect(crossed.rows).toEqual([]);
      const text = await insight(t, { study, question: 'note', measure: 'list', filters: { 'segment:gender': ['male'] } });
      expect(text.rows).toEqual([]);
    }));

  it('name no reviewer of a panel study: the reviewer breakdown is refused and a text answer\'s list carries no address', () =>
    inTx(async (t) => {
      const { study } = await six(t);
      expect(await t.errorOf(`select public.console_insight($1::jsonb)`, [JSON.stringify({ study, question: 'verdict', measure: 'share', by: ['reviewer'] })])).toBe(INVALID);
      expect(await t.errorOf(`select public.console_insight($1::jsonb)`, [JSON.stringify({ study, question: 'verdict', measure: 'share', filters: { reviewer: ['r0@example.com'] } })])).toBe(INVALID);
      const list = await insight(t, { study, question: 'note', measure: 'list' });
      expect(list.rows[0]?.entries?.every((e) => e.reviewer === null)).toBe(true);
      expect(JSON.stringify(list)).not.toContain('@example.com"');
    }));

  it('still name a member of the organization\'s own study, as before', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, SINGLE);
      await answerOnce(t, [w.viewer], study);
      await t.as(w.viewer);
      const byReviewer = await insight(t, { study, question: 'verdict', measure: 'share', by: ['reviewer'] });
      expect(byReviewer.rows.map((r) => r.group)).toEqual([{ reviewer: 'viewer@acme.test' }]);
      expect(byReviewer.hidden).toBe(0);
    }));
});
