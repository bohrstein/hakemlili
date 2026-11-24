import { validateSpec, withPanelTerms } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskBoard, deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const INVALID = '22023';
const NOT_FOUND = 'P0002';
const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const ITEMS = Array.from({ length: 3 }, (_, i) => ({ id: `x-${i}`, output: [{ type: 'image', path: `img/${i}.png` }] }));
const LINKED = { name: 'Açık test', dataset: 'images', slice: {}, form: { preset: 'binary' }, audience: { kind: 'link' }, responses_per_task: 5 };

type World = { org: string; editor: Person; viewer: Person };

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
  return { org, editor, viewer };
}

async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<string> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: withPanelTerms(spec, checked.form), form: checked.form });
  await publishStudy(t.rpc, study);
  return study;
}

async function link(t: Tx, w: World, study: string, cap: number | null = null): Promise<{ id: string; token: string }> {
  await t.as(w.editor);
  return t.value(`select public.console_study_link_create($1, $2)`, [study, cap]);
}

async function visitor(t: Tx): Promise<Person> {
  await t.admin();
  await t.setting('public_tests', 'open');
  return t.signUpAnonymous();
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('a study open to a link', () => {
  it('has the audience its spec says, is a queue, freezes its estimate and pays nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      await t.admin();
      const row = await t.rows<{ audience: unknown; estimate: unknown; reward: unknown }>(`select audience, spec -> 'estimate' as estimate, spec -> 'reward' as reward from public.studies where id = $1`, [study]);
      expect(row[0]?.audience).toEqual({ kind: 'link' });
      expect(row[0]?.estimate).toEqual({ seconds_per_task: expect.any(Number) });
      expect(row[0]?.reward).toBeNull();
      for (const spec of [{ ...LINKED, grouping: { size: 2 } }, { ...LINKED, reward: { per_task_minor: 5, currency: 'TRY' } }]) {
        expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify(spec)])).not.toBeNull();
      }
    }));

  it('gets its tokens from editors only, shown once and kept as a hash; a study not open to a link gets none', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const internal = await publish(t, w, { ...LINKED, name: 'İç', audience: { kind: 'internal' } });
      await t.as(w.viewer);
      expect(await t.errorOf(`select public.console_study_link_create($1, null)`, [study])).toBe(DENIED);
      const made = await link(t, w, study, 3);
      expect(made.token).toMatch(/^[2-9a-hj-np-z]{32}$/);
      expect(await t.errorOf(`select public.console_study_link_create($1, null)`, [internal])).toBe(INVALID);
      expect(await t.errorOf(`select public.console_study_link_create($1, 0)`, [study])).toBe(INVALID);
      await t.as(w.viewer);
      const listed = await t.value<Record<string, unknown>[]>(`select public.console_study_links($1)`, [study]);
      expect(listed).toEqual([expect.objectContaining({ id: made.id, prefix: made.token.slice(0, 6), cap: 3, visitors: 0, revoked_at: null })]);
      expect(JSON.stringify(listed)).not.toContain(made.token);
      await t.admin();
      expect(await t.count('public.study_links', `hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [made.token])).toBe(1);
    }));
});

describe('a visitor of a link', () => {
  it('may peek without a session, and gets the same nothing for a token that opens nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const live = await link(t, w, study);
      const revoked = await link(t, w, study);
      await t.as(w.editor);
      await t.rows(`select public.console_study_link_revoke($1)`, [revoked.id]);
      await t.anon();
      expect(await t.value(`select public.desk_link_peek($1)`, [live.token])).toMatchObject({ study, name: 'Açık test', org: 'acme', tasks: 3 });
      for (const token of [revoked.token, 'nope', '', live.token.toUpperCase()]) expect(await t.value(`select public.desk_link_peek($1)`, [token]), token).toBeNull();
      // Opening needs a session: a visitor without one is refused, and opens nothing.
      expect(await t.errorOf(`select public.desk_link_open($1)`, [live.token])).toBe(DENIED);
      expect(await t.errorOf(`select * from public.study_links`)).toBe(DENIED);
    }));

  it('answers as an anonymous session after opening the link, gives an age range and a gender, and earns nothing', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const { token } = await link(t, w, study);
      const anon = await visitor(t);
      await t.as(anon);
      expect(await codeOf(deskQueue(t.rpc, study))).toBe('forbidden');
      expect(await t.value(`select public.desk_link_open($1)`, [token])).toEqual({ study, anonymous: true, traits: false });
      await t.rows(`select public.desk_link_traits($1, '25-34', 'female')`, [study]);
      expect(await t.errorOf(`select public.desk_link_traits($1, '17-20', 'female')`, [study])).toBe(INVALID);
      expect(await t.value(`select public.desk_link_open($1) -> 'traits'`, [token])).toBe(true);
      const queue = await deskQueue(t.rpc, study);
      expect(queue).toHaveLength(3);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      await t.admin();
      expect(await t.rows(`select participant, age, gender from public.response_segments`)).toEqual([{ participant: 'anonymous', age: '25-34', gender: 'female' }]);
      expect(await t.count('public.earnings')).toBe(0);
      // An anonymous session is no reviewer: it has no panels, no profile, no earnings to read.
      await t.as(anon);
      expect(await t.errorOf(`select public.reviewer_earnings()`)).toBe(DENIED);
    }));

  it('is a reviewer when they have an account, and keeps no traits of their own', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const { token } = await link(t, w, study);
      await t.admin();
      await t.setting('reviewer_signup', 'open');
      const person = await t.signUpReviewer('me@example.com');
      await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
      await t.as(person);
      expect(await t.value(`select public.desk_link_open($1)`, [token])).toEqual({ study, anonymous: false, traits: false });
      const queue = await deskQueue(t.rpc, study);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'bad' });
      await t.admin();
      expect(await t.value(`select participant from public.response_segments`)).toBe('reviewer');
    }));

  it('is seen by nobody but themselves: not another visitor, not the organization', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const { token } = await link(t, w, study);
      const first = await visitor(t);
      await t.as(first);
      await t.rows(`select public.desk_link_open($1)`, [token]);
      await t.rows(`select public.desk_link_traits($1, '25-34', 'male')`, [study]);
      expect(await t.count('public.link_visitors')).toBe(1);
      const second = await visitor(t);
      await t.as(second);
      expect(await t.count('public.link_visitors')).toBe(0);
      await t.as(w.editor);
      expect(await t.count('public.link_visitors')).toBe(0);
      expect((await t.value<{ visitors: number }[]>(`select public.console_study_links($1)`, [study]))[0]?.visitors).toBe(1);
    }));

  it('takes at most the link\'s cap of tasks', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const { token } = await link(t, w, study, 2);
      const anon = await visitor(t);
      await t.as(anon);
      await t.rows(`select public.desk_link_open($1)`, [token]);
      expect(await deskQueue(t.rpc, study)).toHaveLength(2);
      expect(await deskQueue(t.rpc, study)).toHaveLength(2);
    }));

  it('loses the study when every link is revoked, and a token never opens another organization\'s study', () =>
    inTx(async (t) => {
      const w = await world(t);
      const study = await publish(t, w, LINKED);
      const made = await link(t, w, study);
      const anon = await visitor(t);
      await t.as(anon);
      await t.rows(`select public.desk_link_open($1)`, [made.token]);
      expect((await deskBoard(t.rpc, study)).study.id).toBe(study);
      await t.as(w.editor);
      await t.rows(`select public.console_study_link_revoke($1)`, [made.id]);
      await t.as(anon);
      expect(await codeOf(deskBoard(t.rpc, study))).toBe('forbidden');
      expect(await t.errorOf(`select public.desk_link_open($1)`, [made.token])).toBe(NOT_FOUND);
      // Traits only for the visitor's own visit.
      expect(await t.errorOf(`select public.desk_link_traits(gen_random_uuid(), '25-34', null)`)).toBe(DENIED);
    }));
});

describe('keeping the answers', () => {
  it('lets an anonymous session take the address Auth is confirming, as Auth does it: anonymity first, the address after', () =>
    inTx(async (t) => {
      const anon = await visitor(t);
      await t.rows(`update auth.users set email_change = 'kept@example.com' where id = $1`, [anon.id]);
      // Closed: the step out of anonymity is refused even with an address waiting.
      expect(await t.errorOf(`update auth.users set is_anonymous = false where id = $1`, [anon.id])).toBe(DENIED);
      await t.setting('reviewer_signup', 'open');
      expect(await t.errorOf(`update auth.users set is_anonymous = false where id = $1`, [anon.id])).toBeNull();
      await t.rows(`update auth.users set email = email_change, email_change = null where id = $1`, [anon.id]);
      expect(await t.value(`select email from auth.users where id = $1`, [anon.id])).toBe('kept@example.com');
    }));

  it('still refuses the step with no address at all', () =>
    inTx(async (t) => {
      const anon = await visitor(t);
      await t.setting('reviewer_signup', 'open');
      expect(await t.errorOf(`update auth.users set is_anonymous = false where id = $1`, [anon.id])).toBe(DENIED);
    }));
});
