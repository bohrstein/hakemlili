import { describe, expect, it } from 'vitest';
import { presetForm, resolveForm } from '@hakemli/core';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { runImport } from '../../src/importer';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const text = (value: string) => [{ type: 'text', text: value }];
const ITEMS = ['v-1', 'v-2', 'v-3', 'v-4', 'f-1'].map((id) => ({ id, variant: 'current', output: text(id), fields: { family: id.startsWith('f') ? 'failed' : 'ugc' } }));

type World = { org: string; dataset: string; ayse: Person; mehmet: Person };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('hubx');
  const editor = await t.memberOf(org, 'editor@hubx.test', 'editor');
  const ayse = await t.memberOf(org, 'ayse@hubx.test', 'viewer');
  const mehmet = await t.memberOf(org, 'mehmet@hubx.test', 'viewer');
  // Someone with an account, but in another organization.
  await t.memberOf(await t.org('baska'), 'stranger@other.test', 'owner');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  const bytes = new TextEncoder().encode(`${ITEMS.map((item) => JSON.stringify(item)).join('\n')}\n`);
  const run = await beginImport(t.rpc, dataset, { label: 'Eski', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, run, async (offset, length) => bytes.subarray(offset, offset + length));
  await t.admin();
  return { org, dataset, ayse, mehmet };
}

/** The review form the tool writes: a verdict, free tags and notes. */
function reviewForm() {
  const resolved = resolveForm(
    { preset: 'binary', questions: [{}, { type: 'multi', key: 'focus', label: 'Odak noktaları', options: [], allowCustom: true }, { type: 'text', key: 'notes', label: 'Notlar' }] },
    { locale: 'tr' },
  );
  if (!resolved.ok) throw new Error(JSON.stringify(resolved.problems));
  return resolved.form;
}

function reviewPlan(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'review-desk-incelemeler',
    name: 'Review Desk · incelemeler',
    language: 'tr',
    form: reviewForm(),
    mode: 'independent',
    responses_per_task: 2,
    items: ['v-1', 'v-2', 'v-3', 'v-4'],
    groups: [
      { number: 1, items: ['v-3', 'v-1'] },
      { number: 2, items: ['v-2', 'v-4'] },
    ],
    responses: [
      { item: 'v-1', email: 'Ayse@hubx.test', answers: { verdict: 'good', focus: ['eller'] }, created_at: '2026-10-01T09:00:00Z', updated_at: '2026-10-01T09:05:00Z' },
      { item: 'v-1', email: 'mehmet@hubx.test', answers: { verdict: 'bad', focus: ['eller', 'fizik'], notes: 'bulanık' }, created_at: '2026-10-02T09:00:00Z', updated_at: '2026-10-02T09:00:00Z' },
      { item: 'v-3', email: 'ayse@hubx.test', answers: { verdict: 'bad' }, created_at: '2026-10-03T09:00:00Z', updated_at: '2026-10-03T09:00:00Z' },
    ],
    ...overrides,
  };
}

async function migrate(t: Tx, w: World, plan: Record<string, unknown>) {
  await t.service();
  return t.rpc.rpc('ops_migrate_study', { p_org: w.org, p_dataset: w.dataset, p_plan: plan });
}

describe('migrating the old Review Desk (0011)', () => {
  it('writes a closed study with the old groups, and every decision by its reviewer at its time', () =>
    inTx(async (t) => {
      const w = await world(t);
      const { data, error } = await migrate(t, w, reviewPlan());
      expect(error).toBeNull();
      expect(data).toMatchObject({ tasks: 4, groups: 2, responses: 3 });
      const study = (data as { study: string }).study;
      await t.admin();
      expect(await t.rows(`select status, response_mode, responses_per_task, task_count, group_count, (published_at at time zone 'UTC')::text as published_at from public.studies where id = $1`, [study])).toEqual([
        { status: 'closed', response_mode: 'independent', responses_per_task: 2, task_count: 4, group_count: 2, published_at: '2026-10-01 09:00:00' },
      ]);
      // The tasks in the plan's order, the groups as they were dealt.
      expect(await t.rows(`select t.seq, i.external_id from public.tasks t join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id where t.study_id = $1 order by t.seq`, [study])).toEqual(
        ['v-1', 'v-2', 'v-3', 'v-4'].map((external_id, index) => ({ seq: index + 1, external_id })),
      );
      expect(await t.rows(`select gt.number, gt.position, i.external_id from public.group_tasks gt join public.task_items ti on ti.task_id = gt.task_id join public.items i on i.id = ti.item_id where gt.study_id = $1 order by 1, 2`, [study])).toEqual([
        { number: 1, position: 1, external_id: 'v-3' },
        { number: 1, position: 2, external_id: 'v-1' },
        { number: 2, position: 1, external_id: 'v-2' },
        { number: 2, position: 2, external_id: 'v-4' },
      ]);
      // Each response is its reviewer's, at its old time, marked as migrated.
      expect(await t.rows(`select u.email, (r.created_at at time zone 'UTC')::text as created_at, (r.updated_at at time zone 'UTC')::text as updated_at, r.duration_ms, r.client from public.responses r join auth.users u on u.id = r.user_id where r.study_id = $1 order by r.created_at`, [study])).toEqual([
        { email: 'ayse@hubx.test', created_at: '2026-10-01 09:00:00', updated_at: '2026-10-01 09:05:00', duration_ms: 0, client: { migrated: 'review-desk' } },
        { email: 'mehmet@hubx.test', created_at: '2026-10-02 09:00:00', updated_at: '2026-10-02 09:00:00', duration_ms: 0, client: { migrated: 'review-desk' } },
        { email: 'ayse@hubx.test', created_at: '2026-10-03 09:00:00', updated_at: '2026-10-03 09:00:00', duration_ms: 0, client: { migrated: 'review-desk' } },
      ]);
      // The slice holds exactly the plan's items; the counts read back for the report.
      expect(await t.value(`select item_count from public.slices s join public.studies st on st.slice_id = s.id where st.id = $1`, [study])).toBe(4);
      await t.service();
      const counts = (await t.rpc.rpc('ops_migrate_counts', { p_study: study })).data;
      expect(counts).toEqual({ tasks: 4, groups: 2, grouped: 4, responses: 3, answers: { verdict: { good: 1, bad: 2 }, focus: { eller: 2, fizik: 1 }, notes: { text: 1 } } });
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'study.migrated' and target = $1`, [study])).toBe(1);
    }));

  it('writes a shared study\'s one decision per item with its history', () =>
    inTx(async (t) => {
      const w = await world(t);
      const picks = resolveForm({ preset: 'classify', questions: [{ key: 'pick', label: 'Seçim', options: [{ key: 'sure', label: 'Kesin' }, { key: 'maybe', label: 'Belki' }, { key: 'no', label: 'Hayır' }] }] }, { locale: 'tr' });
      if (!picks.ok) throw new Error('form');
      const { data, error } = await migrate(t, w, {
        slug: 'review-desk-secimler',
        name: 'Review Desk · seçimler',
        form: picks.form,
        mode: 'shared',
        responses_per_task: 1,
        items: ['v-1', 'v-2'],
        groups: null,
        responses: [
          { item: 'v-1', email: 'ayse@hubx.test', answers: { pick: 'sure' }, created_at: '2026-10-01T09:00:00Z', updated_at: '2026-10-01T09:00:00Z' },
          { item: 'v-2', email: 'mehmet@hubx.test', answers: { pick: 'no' }, created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z' },
        ],
      });
      expect(error).toBeNull();
      const study = (data as { study: string }).study;
      await t.admin();
      expect(await t.count('public.responses', 'study_id = $1 and shared', [study])).toBe(2);
      expect(await t.count('public.response_history', 'study_id = $1', [study])).toBe(2);
      expect(await t.value(`select group_count from public.studies where id = $1`, [study])).toBeNull();
    }));

  it('refuses a plan with an item outside the dataset, a stranger, an answer the form refuses, or a group outside the plan, and writes nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      const base = reviewPlan();
      const responses = base.responses as Record<string, unknown>[];
      expect((await migrate(t, w, reviewPlan({ items: ['v-1', 'gone'] }))).error?.code).toBe('P0002');
      expect((await migrate(t, w, reviewPlan({ responses: [{ ...responses[0], email: 'stranger@other.test' }] }))).error?.code).toBe('P0002');
      expect((await migrate(t, w, reviewPlan({ responses: [{ ...responses[0], answers: { verdict: 'maybe' } }] }))).error?.code).toBe('22023');
      expect((await migrate(t, w, reviewPlan({ responses: [{ ...responses[0], item: 'v-9' }] }))).error?.code).toBe('22023');
      expect((await migrate(t, w, reviewPlan({ groups: [{ number: 1, items: ['v-1', 'f-1'] }] }))).error?.code).toBe('22023');
      expect((await migrate(t, w, reviewPlan({ items: ['v-1', 'v-1'] }))).error?.code).toBe('22023');
      expect((await migrate(t, w, reviewPlan({ mode: 'both' }))).error?.code).toBe('22023');
      expect((await migrate(t, w, reviewPlan({ form: { ...presetForm('ab', { locale: 'tr', layout: 'pair' }) } }))).error?.code).toBe('22023');
      // Two decisions of one reviewer on one item would be two answers where the desk allows one.
      expect((await migrate(t, w, reviewPlan({ responses: [responses[0], responses[0]] }))).error?.code).toBe('23505');
      await t.admin();
      expect(await t.count('public.studies', 'org_id = $1', [w.org])).toBe(0);
      expect(await t.count('public.slices', 'org_id = $1', [w.org])).toBe(0);
      // The same study twice is refused by its slug.
      expect((await migrate(t, w, reviewPlan())).error).toBeNull();
      expect((await migrate(t, w, reviewPlan())).error?.code).toBe('23505');
    }));

  it('is ours alone: a member and a visitor cannot call either function', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.ayse);
      expect(await t.errorOf(`select public.ops_migrate_study($1, $2, '{}'::jsonb)`, [w.org, w.dataset])).toBe(DENIED);
      expect(await t.errorOf(`select public.ops_migrate_counts($1)`, [w.dataset])).toBe(DENIED);
      await t.anon();
      expect(await t.errorOf(`select public.ops_migrate_study($1, $2, '{}'::jsonb)`, [w.org, w.dataset])).toBe(DENIED);
    }));
});
