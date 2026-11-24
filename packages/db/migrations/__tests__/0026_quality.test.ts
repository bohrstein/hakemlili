import { CONSENT_KINDS, CURRENT_CONSENTS, panelTerms, validateSpec, withPanelTerms, type FormDefinition } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { publishStudy, saveStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const INVALID = '22023';
const NOT_FOUND = 'P0002';
const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const SINGLES = Array.from({ length: 4 }, (_, i) => ({ id: `s-${i}`, output: [{ type: 'image', path: `img/${i}.png` }] }));
/** Twelve cases, each a pair of model-a and model-b. */
const PAIRS = Array.from({ length: 12 }, (_, c) =>
  ['model-a', 'model-b'].map((variant) => ({ id: `p-${c}-${variant.slice(-1)}`, case: `c-${c}`, variant, output: [{ type: 'image', path: `p/${c}${variant}.png` }] })),
).flat();
const SINGLE = { name: 'Görseller', dataset: 'images', slice: {}, form: { preset: 'binary' } };
const PAIRED = { name: 'Karşılaştırma', dataset: 'pairs', slice: {}, form: { preset: 'ab_tie' }, pairing: { compare: ['model-a', 'model-b'] } };

type World = { org: string; editor: Person; viewer: Person; panel: string; panelId: string; code: string; staff: Person };

async function dataset(t: Tx, org: string, name: string, items: unknown[]) {
  const connection = await saveConnection(t.rpc, org, { name, bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const id = await createDataset(t.rpc, org, connection, name);
  const bytes = manifest(items);
  await runImport(t.rpc, await beginImport(t.rpc, id, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length }), read(bytes));
}

async function world(t: Tx, mode: 'code' | 'request' = 'code'): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
  const staff = await t.person('staff@hakemli.test');
  await t.rows(`select public.ops_staff_add('Staff@Hakemli.test')`);
  await t.as(editor);
  await dataset(t, org, 'Images', SINGLES);
  await dataset(t, org, 'Pairs', PAIRS);
  const panel = await t.value<{ slug: string; id: string }>(`select public.console_panel_create($1, 'İzmir', $2)`, [org, mode]);
  const code = await t.value<string>(`select public.console_panel_invite_create($1, null, null) ->> 'code'`, [panel.id]);
  return { org, editor, viewer, panel: panel.slug, panelId: panel.id, code, staff };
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

/**
 * A test runs in one transaction, where the clock stands still: every answer would take no time at all. This lets
 * `seconds` pass for the person before their next answer, as the desk measures it (from the task's issue or their last
 * answer).
 */
async function wait(t: Tx, person: Person, seconds: number) {
  await t.admin();
  await t.rows(
    `update public.assignments set issued_at = issued_at - make_interval(secs => $2), answered_at = answered_at - make_interval(secs => $2) where user_id = $1`,
    [person.id, seconds],
  );
  await t.as(person);
}

const flags = (t: Tx) => t.admin().then(() => t.rows<{ kind: string; state: string; user_id: string; detail: Record<string, unknown> }>(`select kind, state, user_id, detail from public.quality_events order by created_at, kind`));

describe('an answer that came too fast', () => {
  it('is flagged in a panel study, against a quarter of the estimate, and not when it took its time', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await wait(t, ayse, 60);
      await submitAnswers(t.rpc, queue[1]!.task, { verdict: 'good' });
      await t.admin();
      const seconds = await t.value<number>(`select (spec #>> '{estimate,seconds_per_task}')::int from public.studies where id = $1`, [study]);
      expect(await flags(t)).toEqual([{ kind: 'too_fast', state: 'open', user_id: ayse.id, detail: { duration_ms: 0, floor_ms: Math.ceil(seconds * 250) } }]);
    }));

  it('is never flagged in the organization\'s own study', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, SINGLE);
      await t.as(w.viewer);
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      expect(await flags(t)).toEqual([]);
    }));
});

describe('picking the same side', () => {
  /** Answers every task in the queue, picking the item on the left except for the first `right` tasks. */
  async function pickSides(t: Tx, person: Person, study: string, right: number) {
    await t.as(person);
    const queue = await deskQueue(t.rpc, study);
    expect(queue).toHaveLength(12);
    for (const [i, task] of queue.entries()) {
      const left = task.presented === 'ab' ? 'a' : 'b';
      const pick = i < right ? (left === 'a' ? 'b' : 'a') : left;
      await submitAnswers(t.rpc, task.task, { better: pick });
    }
  }

  it('is flagged at the twelfth pick when eleven or twelve were on one side, whichever items those were', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...PAIRED, audience: { kind: 'panel', panel: w.panel }, responses_per_task: 3 });
      const left = await reviewer(t, w, 'left@example.com');
      await pickSides(t, left, study, 0);
      const almost = await reviewer(t, w, 'almost@example.com');
      await pickSides(t, almost, study, 1);
      const reads = await reviewer(t, w, 'reads@example.com');
      await pickSides(t, reads, study, 2);
      const sides = (await flags(t)).filter((f) => f.kind === 'same_side');
      expect(sides).toEqual([
        { kind: 'same_side', state: 'open', user_id: left.id, detail: { of: 12, left: 12, right: 0 } },
        { kind: 'same_side', state: 'open', user_id: almost.id, detail: { of: 12, left: 11, right: 1 } },
      ]);
    }));

  it('does not count a tie', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...PAIRED, audience: { kind: 'panel', panel: w.panel } });
      await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      expect(queue).toHaveLength(12);
      for (const [i, task] of queue.entries()) await submitAnswers(t.rpc, task.task, { better: i === 0 ? 'tie' : task.presented === 'ab' ? 'a' : 'b' });
      // Eleven picks, all on the left, and a tie: not yet twelve picks.
      expect((await flags(t)).filter((f) => f.kind === 'same_side')).toEqual([]);
    }));
});

describe('a flagged answer\'s earning', () => {
  it('waits for our staff: an open flag holds it, a dismissed one lets it mature, a confirmed one voids it', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study, form } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      for (const task of queue.slice(0, 3)) await submitAnswers(t.rpc, task.task, { verdict: 'good' });
      const reward = panelTerms(form).reward.per_task_minor;
      await t.admin();
      await t.rows(`update public.earnings set payable_at = now() - interval '1 second'`);
      await t.as(ayse);
      expect(await t.value(`select public.reviewer_earnings()`)).toMatchObject({ pending: 3 * reward, payable: 0 });

      await t.as(w.staff);
      const open = await t.value<Record<string, unknown>[]>(`select public.staff_quality_queue()`);
      expect(open).toHaveLength(3);
      expect(open[0]).toMatchObject({ kind: 'too_fast', study: 'Görseller', org: 'acme', reviewer: 'ayse@example.com', duration_ms: 0, earning_minor: reward });
      const [dismissed, confirmed] = open.map((f) => f.id as string);
      await t.rows(`select public.staff_quality_decide($1, 'dismissed')`, [dismissed]);
      await t.rows(`select public.staff_quality_decide($1, 'confirmed')`, [confirmed]);
      expect(await t.errorOf(`select public.staff_quality_decide($1, 'dismissed')`, [confirmed])).toBe(NOT_FOUND);
      expect(await t.errorOf(`select public.staff_quality_decide($1, 'maybe')`, [open[2]!.id])).toBe(INVALID);
      expect(await t.value(`select public.staff_quality_queue()`)).toHaveLength(1);

      await t.as(ayse);
      expect(await t.value(`select public.reviewer_earnings()`)).toMatchObject({ pending: reward, payable: reward });
      await t.admin();
      expect(await t.rows(`select e.state, e.void_reason from public.earnings e join public.quality_events q on q.response_id = e.response_id where q.id = $1`, [confirmed])).toEqual([
        { state: 'void', void_reason: 'quality' },
      ]);
      expect(await t.rows(`select org_id, actor_id, action from public.audit_log where action like 'quality.%' order by action`)).toEqual([
        { org_id: w.org, actor_id: w.staff.id, action: 'quality.confirmed' },
        { org_id: w.org, actor_id: w.staff.id, action: 'quality.dismissed' },
      ]);
      // What the study spent no longer counts the voided answer.
      await t.as(w.viewer);
      expect(await t.value(`select public.console_study_spend($1) -> 'spent_minor'`, [study])).toBe(2 * reward);
    }));
});

describe('our staff', () => {
  it('are the only ones who read a flag or call a staff function', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { study } = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: w.panel } });
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await t.admin();
      const flag = await t.value<string>(`select id from public.quality_events`);
      for (const person of [ayse, w.editor]) {
        await t.as(person);
        expect(await t.value(`select public.staff_whoami()`)).toEqual({ staff: false });
        expect(await t.count('public.quality_events')).toBe(0);
        expect(await t.errorOf(`select public.staff_quality_queue()`)).toBe(DENIED);
        expect(await t.errorOf(`select public.staff_quality_decide($1, 'dismissed')`, [flag])).toBe(DENIED);
        expect(await t.errorOf(`select public.staff_panel_requests()`)).toBe(DENIED);
        expect(await t.errorOf(`select public.staff_panel_decide($1, 'R-AAAA', 'approve')`, [w.panelId])).toBe(DENIED);
        expect(await t.errorOf(`select public.ops_staff_add($1)`, [person.email])).toBe(DENIED);
        expect(await t.errorOf(`select * from private.staff`)).toBe(DENIED);
      }
      await t.anon();
      expect(await t.errorOf(`select * from public.quality_events`)).toBe(DENIED);
      expect(await t.errorOf(`select public.staff_whoami()`)).toBe(DENIED);
      await t.as(w.staff);
      expect(await t.value(`select public.staff_whoami()`)).toEqual({ staff: true });
    }));

  it('are added only by the address of an account that exists', () =>
    inTx(async (t) => {
      await t.admin();
      expect(await t.errorOf(`select public.ops_staff_add('nobody@example.com')`)).toBe(NOT_FOUND);
      expect(await t.errorOf(`select public.ops_staff_add(null)`)).toBe(NOT_FOUND);
      expect(await t.count('private.staff')).toBe(0);
    }));

  it('let a person into a panel that asks for approval, or keep them out', () =>
    inTx(async (t) => {
      const w = await world(t, 'request');
      const ayse = await reviewer(t, w, 'ayse@example.com');
      const mert = await reviewer(t, w, 'mert@example.com');
      await t.as(w.staff);
      const waiting = (await t.value<Record<string, unknown>[]>(`select public.staff_panel_requests()`)).sort((a, b) => String(a.reviewer).localeCompare(String(b.reviewer)));
      expect(waiting).toEqual([
        expect.objectContaining({ panel: w.panelId, panel_name: 'İzmir', org: 'acme', reviewer: 'ayse@example.com', ready: true, gender: 'female', city: '35' }),
        expect.objectContaining({ reviewer: 'mert@example.com' }),
      ]);
      const [first, second] = waiting.map((m) => m.code as string);
      await t.rows(`select public.staff_panel_decide($1, $2, 'approve')`, [w.panelId, first]);
      await t.rows(`select public.staff_panel_decide($1, $2, 'reject')`, [w.panelId, second]);
      expect(await t.errorOf(`select public.staff_panel_decide($1, $2, 'approve')`, [w.panelId, second])).toBe(NOT_FOUND);
      expect(await t.errorOf(`select public.staff_panel_decide($1, $2, 'later')`, [w.panelId, first])).toBe(INVALID);
      expect(await t.value(`select public.staff_panel_requests()`)).toEqual([]);
      await t.admin();
      expect(await t.rows(`select user_id, state from public.panel_members order by state`)).toEqual([
        { user_id: ayse.id, state: 'active' },
        { user_id: mert.id, state: 'removed' },
      ]);
      expect(await t.rows(`select action, target from public.audit_log where action like 'panel.request_%' order by action`)).toEqual([
        { action: 'panel.request_approved', target: w.panelId },
        { action: 'panel.request_rejected', target: w.panelId },
      ]);
    }));
});
