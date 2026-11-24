import { CONSENT_KINDS, CURRENT_CONSENTS, panelTerms, validateSpec, withPanelTerms, type FormDefinition } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers, undoAnswer } from '../../src/desk';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const ITEMS = Array.from({ length: 3 }, (_, i) => ({ id: `x-${i}`, output: [{ type: 'image', path: `img/${i}.png` }] }));
const SINGLE = { name: 'Görseller', dataset: 'images', slice: {}, form: { preset: 'binary' } };

type World = { org: string; editor: Person; viewer: Person; panel: string; code: string };

async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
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

async function reviewer(t: Tx, w: World, email: string): Promise<Person> {
  await t.admin();
  await t.setting('reviewer_signup', 'open');
  const person = await t.signUpReviewer(email);
  await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
  await t.as(person);
  for (const kind of CONSENT_KINDS) await t.rows(`select public.reviewer_consent_accept($1, $2)`, [kind, CURRENT_CONSENTS[kind]]);
  await t.rows(`select public.reviewer_profile_save(1990, 'female', '35', 'bachelor', 'design')`);
  await t.rows(`select public.reviewer_panel_join($1)`, [w.code]);
  return person;
}

async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<{ study: string; form: FormDefinition }> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: withPanelTerms(spec, checked.form), form: checked.form });
  await publishStudy(t.rpc, study);
  return { study, form: checked.form };
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

/**
 * A test runs in one transaction, where the clock stands still and every answer would take no time, which 0026 flags as
 * too fast. This lets `seconds` pass for the person before their next answer, as the desk measures it.
 */
async function wait(t: Tx, person: Person, seconds: number) {
  await t.admin();
  await t.rows(
    `update public.assignments set issued_at = issued_at - make_interval(secs => $2), answered_at = answered_at - make_interval(secs => $2) where user_id = $1`,
    [person.id, seconds],
  );
  await t.as(person);
}

const earnings = (t: Tx) => t.value<{ pending: number; payable: number; paid: number; next_payable_at: string | null; studies: Record<string, unknown>[] }>(`select public.reviewer_earnings()`);

describe('a panel study\'s reward', () => {
  it('must be carried by a panel study, in whole kuruş, and by no other study', () =>
    inTx(async (t) => {
      const w = await world(t);
      const checked = validateSpec({ ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      if (!checked.ok) throw new Error('spec');
      await t.as(w.editor);
      // Saved without its terms, as an old client would: refused.
      expect(await codeOf(saveStudy(t.rpc, w.org, { spec: { ...SINGLE, audience: { kind: 'panel', panel: w.panel } }, form: checked.form }))).toBe('invalid');
      const internal = validateSpec(SINGLE);
      if (!internal.ok) throw new Error('spec');
      expect(await codeOf(saveStudy(t.rpc, w.org, { spec: { ...SINGLE, reward: { per_task_minor: 25, currency: 'TRY' } }, form: internal.form }))).toBe('invalid');
      await t.admin();
      const audience = { kind: 'panel', panel: w.panel };
      for (const reward of [{ per_task_minor: 0, currency: 'TRY' }, { per_task_minor: 2.5, currency: 'TRY' }, { per_task_minor: 100001, currency: 'TRY' }, { per_task_minor: 25, currency: 'USD' }, { per_task_minor: 25 }]) {
        expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify({ ...SINGLE, audience, reward })]), JSON.stringify(reward)).toBe('reward');
      }
      expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify({ ...SINGLE, audience, reward: { per_task_minor: 25, currency: 'TRY' }, estimate: { seconds_per_task: 0 } })])).toBe('estimate');
      expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify({ ...SINGLE, estimate: { seconds_per_task: 5 } })])).toBe('estimate');
    }));
});

describe('earnings', () => {
  it('are one row per answer to a panel study, at the frozen reward, pending for seven days', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, form } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await submitAnswers(t.rpc, queue[1]!.task, { verdict: 'bad' });
      // Answering the same task again changes the answer, not the pay.
      await submitAnswers(t.rpc, queue[1]!.task, { verdict: 'good' });
      const reward = panelTerms(form).reward.per_task_minor;
      const rows = await t.rows<{ amount_minor: string; currency: string; state: string; days: string }>(
        `select amount_minor, currency, state, extract(day from payable_at - created_at)::text as days from public.earnings order by created_at`,
      );
      expect(rows).toEqual([
        { amount_minor: String(reward), currency: 'TRY', state: 'pending', days: '7' },
        { amount_minor: String(reward), currency: 'TRY', state: 'pending', days: '7' },
      ]);
      const mine = await earnings(t);
      expect(mine).toMatchObject({ pending: 2 * reward, payable: 0, paid: 0 });
      expect(mine.studies).toEqual([expect.objectContaining({ study, name: 'Görseller', org: 'acme', answers: 2, pending: 2 * reward })]);
      expect(ayse.id).toMatch(/[0-9a-f-]{36}/);
    }));

  it('go with an undone answer and come back with a new one', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      expect(await t.count('public.earnings')).toBe(1);
      await undoAnswer(t.rpc, queue[0]!.task);
      expect(await t.count('public.earnings')).toBe(0);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'bad' });
      expect(await t.count('public.earnings')).toBe(1);
    }));

  it('become payable once their seven days are over, when read', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, form } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      await wait(t, ayse, 60);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await wait(t, ayse, 60);
      await submitAnswers(t.rpc, queue[1]!.task, { verdict: 'good' });
      const reward = panelTerms(form).reward.per_task_minor;
      expect((await earnings(t)).next_payable_at).not.toBeNull();
      // One answer's week is over; the other's is not.
      await t.admin();
      await t.rows(`update public.earnings set payable_at = now() - interval '1 second' where id = (select id from public.earnings order by created_at limit 1)`);
      await t.as(ayse);
      expect(await earnings(t)).toMatchObject({ pending: reward, payable: reward });
      await t.admin();
      expect(await t.count('public.earnings', `state = 'payable'`)).toBe(1);
    }));

  it('are not earned by an answer to an internal study', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, SINGLE);
      await t.as(w.viewer);
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await t.admin();
      expect(await t.count('public.responses')).toBe(1);
      expect(await t.count('public.earnings')).toBe(0);
    }));

  it('are read by the person who earned them, and by nobody else: a company sees only what a study spent', () =>
    inTx(async (t) => {
      const w = await world(t);
      // Two answers a task, so the second reviewer is issued tasks the first one holds.
      const { study, form } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 2 });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      let queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      const other = await reviewer(t, w, 'other@example.com');
      queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      expect(await t.count('public.earnings')).toBe(1);
      expect(other.id).not.toBe(ayse.id);
      await t.as(w.viewer);
      expect(await t.count('public.earnings')).toBe(0);
      const reward = panelTerms(form).reward.per_task_minor;
      const spend = await t.value<Record<string, unknown>>(`select public.console_study_spend($1)`, [study]);
      expect(spend).toEqual({ reward_minor: reward, currency: 'TRY', answers: 2, spent_minor: 2 * reward, planned_minor: 6 * reward });
      expect(JSON.stringify(spend)).not.toContain(ayse.id);
      const elsewhere = await world(t, 'globex');
      await t.as(elsewhere.editor);
      expect(await t.errorOf(`select public.console_study_spend($1)`, [study])).toBe(DENIED);
      expect(await t.count('public.earnings')).toBe(0);
      await t.anon();
      expect(await t.errorOf(`select * from public.earnings`)).toBe(DENIED);
      expect(await t.errorOf(`select public.reviewer_earnings()`)).toBe(DENIED);
      // No client writes a money row.
      await t.as(ayse);
      expect(await t.errorOf(`update public.earnings set amount_minor = 1000000`)).toBe(DENIED);
    }));

  it('are nothing for a study that pays nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, SINGLE);
      await t.as(w.viewer);
      expect(await t.value(`select public.console_study_spend($1)`, [study])).toEqual({ reward_minor: null, currency: null, answers: 0, spent_minor: 0, planned_minor: null });
    }));
});
