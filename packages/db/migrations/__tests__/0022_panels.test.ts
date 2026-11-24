import { CONSENT_KINDS, CURRENT_CONSENTS, panelTerms, validateSpec, withPanelTerms } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskBoard, deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy, setStudyStatus } from '../../src/studies';
import { DENIED, inTx, type Person, type Tx } from '../../test/helpers';

const INVALID = '22023';
const NOT_FOUND = 'P0002';

const read = (bytes: Uint8Array) => async (offset: number, length: number) => bytes.subarray(offset, offset + length);
const manifest = (items: unknown[]) => new TextEncoder().encode(`${items.map((item) => JSON.stringify(item)).join('\n')}\n`);
const ITEMS = Array.from({ length: 4 }, (_, i) => ({ id: `x-${i}`, output: [{ type: 'image', path: `img/${i}.png` }], fields: { family: 'ugc' } }));

type World = { org: string; owner: Person; editor: Person; viewer: Person };

async function world(t: Tx, slug = 'acme'): Promise<World> {
  await t.admin();
  const org = await t.org(slug);
  const owner = await t.memberOf(org, `owner@${slug}.test`, 'owner');
  const editor = await t.memberOf(org, `editor@${slug}.test`, 'editor');
  const viewer = await t.memberOf(org, `viewer@${slug}.test`, 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Images', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Images');
  const bytes = manifest(ITEMS);
  const id = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, id, read(bytes));
  return { org, owner, editor, viewer };
}

/** A reviewer with an account, ready unless told otherwise (0021). */
async function reviewer(t: Tx, email: string, { ready = true } = {}): Promise<Person> {
  await t.admin();
  await t.setting('reviewer_signup', 'open');
  const person = await t.signUpReviewer(email);
  await t.rows(`update auth.users set email_confirmed_at = now() where id = $1`, [person.id]);
  if (ready) {
    await t.as(person);
    for (const kind of CONSENT_KINDS) await t.rows(`select public.reviewer_consent_accept($1, $2)`, [kind, CURRENT_CONSENTS[kind]]);
    await t.rows(`select public.reviewer_profile_save(1990, 'female', '35', 'bachelor', 'design')`);
  }
  await t.admin();
  return person;
}

async function panel(t: Tx, w: World, name = 'İzmir paneli', mode: 'code' | 'request' = 'code'): Promise<{ id: string; slug: string }> {
  await t.as(w.editor);
  return t.value(`select public.console_panel_create($1, $2, $3)`, [w.org, name, mode]);
}

async function code(t: Tx, w: World, panelId: string, maxUses: number | null = null, days: number | null = null): Promise<string> {
  await t.as(w.editor);
  return t.value<string>(`select public.console_panel_invite_create($1, $2, $3) ->> 'code'`, [panelId, maxUses, days]);
}

const join = (t: Tx, person: Person, value: string) => t.as(person).then(() => t.errorOf(`select public.reviewer_panel_join($1)`, [value]));

const SINGLE = { name: 'Görseller', dataset: 'images', slice: {}, form: { preset: 'binary' } };

/** Saves as the console does: a panel study with its form's estimate and reward (0023), any other without. */
async function publish(t: Tx, w: World, spec: Record<string, unknown>): Promise<string> {
  const checked = validateSpec(spec);
  if (!checked.ok) throw new Error(JSON.stringify(checked.problems));
  await t.as(w.editor);
  const study = await saveStudy(t.rpc, w.org, { spec: withPanelTerms(spec, checked.form), form: checked.form });
  await publishStudy(t.rpc, study);
  return study;
}

const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
  } catch (error) {
    return error instanceof DbError ? error.code : String(error);
  }
  return null;
};

describe('a study\'s audience', () => {
  it('follows its spec, and a panel must be one of the study\'s organization', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const study = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: izmir.slug } });
      await t.admin();
      expect(await t.value(`select audience from public.studies where id = $1`, [study])).toEqual({ kind: 'panel', panel: izmir.slug });
      const internal = await publish(t, w, { ...SINGLE, name: 'İç' });
      await t.admin();
      expect(await t.value(`select audience from public.studies where id = $1`, [internal])).toEqual({ kind: 'internal' });

      const other = await world(t, 'globex');
      const theirs = await panel(t, other, 'Globex paneli');
      const checked = validateSpec({ ...SINGLE, name: 'Yabancı', audience: { kind: 'panel', panel: theirs.slug } });
      if (!checked.ok) throw new Error('spec');
      await t.as(w.editor);
      expect(await codeOf(saveStudy(t.rpc, w.org, { spec: withPanelTerms({ ...SINGLE, name: 'Yabancı', audience: { kind: 'panel', panel: theirs.slug } }, checked.form), form: checked.form }))).toBe('invalid');
    }));

  it('is a queue for a panel: groups and a shared decision are refused, as core refuses them', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      // The database's spec check is a private helper: asked here as the owner.
      await t.admin();
      const audience = { kind: 'panel', panel: izmir.slug };
      for (const spec of [
        { ...SINGLE, audience, grouping: { size: 2 } },
        { ...SINGLE, audience, response_mode: 'shared' },
      ]) {
        expect(validateSpec(spec).ok).toBe(false);
        expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify(spec)])).toBe('audience');
      }
      // An audience nobody defined (a public link became one in 0025).
      expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify({ ...SINGLE, audience: { kind: 'everyone' } })])).toBe('audience');
      // A panel study carries its reward (0023).
      expect(await t.value(`select private.study_spec_problem($1::jsonb, 'single')`, [JSON.stringify({ ...SINGLE, audience, reward: { per_task_minor: 25, currency: 'TRY' } })])).toBeNull();
      // The column holds nothing else either.
      const study = await publish(t, w, { ...SINGLE, name: 'Kolon' });
      await t.admin();
      expect(await t.errorOf(`update public.studies set audience = '{"kind": "everyone"}' where id = $1`, [study])).toBe('23514');
      expect(await t.errorOf(`update public.studies set audience = '{"kind": "panel", "panel": "Not A Slug"}' where id = $1`, [study])).toBe('23514');
    }));
});

describe('panels in the console', () => {
  it('are listed to any member, made and managed by editors and up, and reached by nobody else', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.viewer);
      expect(await t.errorOf(`select public.console_panel_create($1, 'P', 'code')`, [w.org])).toBe(DENIED);
      const izmir = await panel(t, w);
      expect(izmir.slug).toBe('izmir-paneli');
      expect((await panel(t, w)).slug).toBe('izmir-paneli-2');
      await t.as(w.viewer);
      expect(await t.value<unknown[]>(`select public.console_panels($1)`, [w.org])).toHaveLength(2);
      expect(await t.errorOf(`select public.console_panel_invite_create($1, null, null)`, [izmir.id])).toBe(DENIED);
      const other = await world(t, 'globex');
      await t.as(other.owner);
      expect(await t.errorOf(`select public.console_panels($1)`, [w.org])).toBe(DENIED);
      expect(await t.errorOf(`select public.console_panel($1)`, [izmir.id])).toBe(DENIED);
      expect(await t.errorOf(`select public.console_panel_invite_create($1, null, null)`, [izmir.id])).toBe(DENIED);
      expect(await t.count('public.panels')).toBe(0);
      await t.anon();
      expect(await t.errorOf(`select public.console_panels($1)`, [w.org])).toBe(DENIED);
      expect(await t.errorOf(`select * from public.panels`)).toBe(DENIED);
      await t.as(w.editor);
      expect(await t.errorOf(`select public.console_panel_create($1, '', 'code')`, [w.org])).toBe(INVALID);
      expect(await t.errorOf(`select public.console_panel_create($1, 'P', 'open')`, [w.org])).toBe(INVALID);
      await t.admin();
      expect(await t.count('public.audit_log', `action = 'panel.created' and org_id = $1`, [w.org])).toBe(2);
    }));

  it('show a panel\'s people by code, never by address or account, and keep only a code\'s hash', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const value = await code(t, w, izmir.id);
      expect(value).toMatch(/^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/);
      const ayse = await reviewer(t, 'ayse@example.com');
      expect(await join(t, ayse, value)).toBeNull();
      await t.as(w.viewer);
      const seen = await t.value<{ members: Record<string, unknown>[]; invites: Record<string, unknown>[] }>(`select public.console_panel($1)`, [izmir.id]);
      expect(seen.members).toHaveLength(1);
      expect(Object.keys(seen.members[0] ?? {}).sort()).toEqual(['code', 'joined_at', 'state']);
      expect(String(seen.members[0]?.code)).toMatch(/^R-[2-9A-HJ-NP-Z]{4}$/);
      expect(JSON.stringify(seen)).not.toContain('ayse');
      expect(JSON.stringify(seen)).not.toContain(ayse.id);
      expect(JSON.stringify(seen)).not.toContain(value);
      expect(seen.invites[0]).toMatchObject({ prefix: value.slice(0, 5), uses: 1 });
      // A member of the organization cannot read the panel's people directly either.
      expect(await t.count('public.panel_members')).toBe(0);
      await t.admin();
      expect(await t.count('public.panel_invites', `hash = encode(sha256(convert_to($1, 'UTF8')), 'hex')`, [value.replace('-', '')])).toBe(1);
      expect(await t.count('public.panel_invites', `prefix = $1 and hash <> $2`, [value.slice(0, 5), value])).toBe(1);
    }));
});

describe('joining a panel with a code', () => {
  it('takes a code as typed, in any case, with or without its dash; joining again keeps one place', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const value = await code(t, w, izmir.id);
      const ayse = await reviewer(t, 'ayse@example.com');
      expect(await join(t, ayse, ` ${value.toLowerCase().replace('-', ' ')} `)).toBeNull();
      expect(await join(t, ayse, value)).toBeNull();
      const mine = await t.value<{ state: string; panel: string; org: string }[]>(`select public.reviewer_panels()`);
      expect(mine).toEqual([expect.objectContaining({ state: 'active', panel: 'İzmir paneli', org: 'acme' })]);
      await t.admin();
      expect(await t.value(`select uses from public.panel_invites where panel_id = $1`, [izmir.id])).toBe(1);
    }));

  it('gives the same answer for a code that is unknown, revoked, expired or used up', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const once = await code(t, w, izmir.id, 1);
      const revoked = await code(t, w, izmir.id);
      const expiring = await code(t, w, izmir.id, null, 1);
      await t.as(w.editor);
      const revokedId = await t.value<string>(`select id from public.panel_invites where prefix = $1`, [revoked.slice(0, 5)]);
      await t.rows(`select public.console_panel_invite_revoke($1)`, [revokedId]);
      await t.admin();
      await t.rows(`update public.panel_invites set expires_at = now() - interval '1 second' where prefix = $1`, [expiring.slice(0, 5)]);
      const first = await reviewer(t, 'first@example.com');
      const second = await reviewer(t, 'second@example.com');
      expect(await join(t, first, once)).toBeNull();
      for (const value of [once, revoked, expiring, 'ZZZZZ-ZZZZZ', '']) expect(await join(t, second, value), value).toBe(NOT_FOUND);
    }));

  it('puts a person in `requested` where the panel asks for approval, until we approve them', () =>
    inTx(async (t) => {
      const w = await world(t);
      const asks = await panel(t, w, 'Onaylı', 'request');
      const value = await code(t, w, asks.id);
      const ayse = await reviewer(t, 'ayse@example.com');
      await join(t, ayse, value);
      const answer = await t.value<{ state: string; code: string }>(`select public.reviewer_panel_join($1)`, [value]);
      expect(answer.state).toBe('requested');
      expect(await t.errorOf(`select public.ops_panel_member_approve($1, $2)`, [asks.id, answer.code])).toBe(DENIED);
      await t.service();
      await t.rows(`select public.ops_panel_member_approve($1, $2)`, [asks.id, answer.code]);
      await t.as(ayse);
      expect((await t.value<{ state: string }[]>(`select public.reviewer_panels()`))[0]?.state).toBe('active');
    }));

  it('is for a person with an account: not an anonymous session, not a visitor', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const value = await code(t, w, izmir.id);
      await t.admin();
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();
      expect(await join(t, visitor, value)).toBe(DENIED);
      await t.anon();
      expect(await t.errorOf(`select public.reviewer_panel_join($1)`, [value])).toBe(DENIED);
    }));

  it('keeps a removed person out, by their code', () =>
    inTx(async (t) => {
      const w = await world(t);
      const izmir = await panel(t, w);
      const value = await code(t, w, izmir.id);
      const ayse = await reviewer(t, 'ayse@example.com');
      await join(t, ayse, value);
      const mine = await t.value<{ code: string }[]>(`select public.reviewer_panels()`);
      await t.as(w.viewer);
      expect(await t.errorOf(`select public.console_panel_member_remove($1, $2)`, [izmir.id, mine[0]?.code])).toBe(DENIED);
      await t.as(w.editor);
      await t.rows(`select public.console_panel_member_remove($1, $2)`, [izmir.id, mine[0]?.code]);
      expect(await t.errorOf(`select public.console_panel_member_remove($1, 'R-ZZZZ')`, [izmir.id])).toBe(NOT_FOUND);
      expect(await join(t, ayse, value)).toBeNull();
      expect((await t.value<{ state: string }[]>(`select public.reviewer_panels()`))[0]?.state).toBe('removed');
    }));
});

describe('a panel study on the desk', () => {
  async function setUp(t: Tx) {
    const w = await world(t);
    const izmir = await panel(t, w);
    const value = await code(t, w, izmir.id);
    const study = await publish(t, w, { ...SINGLE, audience: { kind: 'panel', panel: izmir.slug }, responses_per_task: 2 });
    return { w, izmir, value, study };
  }

  it('is taken by a ready, active member of the panel, who sees it in their list with the tasks left', () =>
    inTx(async (t) => {
      const { value, study } = await setUp(t);
      const ayse = await reviewer(t, 'ayse@example.com');
      await join(t, ayse, value);
      const checked = validateSpec(SINGLE);
      if (!checked.ok) throw new Error('spec');
      const terms = panelTerms(checked.form);
      // The estimate and reward the study froze (0023), as text, the way `#>>` reads them out of the spec.
      expect(await t.value(`select public.reviewer_tasks()`)).toEqual([
        {
          study, name: 'Görseller', org: 'acme', panel: 'İzmir paneli', done: 0, left: 4,
          seconds_per_task: String(terms.estimate.seconds_per_task), reward_minor: String(terms.reward.per_task_minor), currency: 'TRY',
        },
      ]);
      const queue = await deskQueue(t.rpc, study);
      expect(queue).toHaveLength(4);
      await submitAnswers(t.rpc, queue[0]!.task, { verdict: 'good' });
      expect((await deskBoard(t.rpc, study)).mine.done).toBe(1);
      expect(await t.value(`select public.reviewer_tasks() -> 0 -> 'left'`)).toBe(3);
    }));

  it('is refused to everyone else by every desk function: not ready, removed, another panel, the organization\'s members, an anonymous session', () =>
    inTx(async (t) => {
      const { w, izmir, value, study } = await setUp(t);
      const unready = await reviewer(t, 'unready@example.com', { ready: false });
      await join(t, unready, value);
      const removed = await reviewer(t, 'removed@example.com');
      await join(t, removed, value);
      const removedCode = (await t.value<{ code: string }[]>(`select public.reviewer_panels()`))[0]?.code;
      await t.as(w.editor);
      await t.rows(`select public.console_panel_member_remove($1, $2)`, [izmir.id, removedCode]);
      const other = await world(t, 'globex');
      const theirs = await panel(t, other, 'Globex');
      const theirCode = await code(t, other, theirs.id);
      const outsider = await reviewer(t, 'outsider@example.com');
      await join(t, outsider, theirCode);
      await t.admin();
      await t.setting('public_tests', 'open');
      const visitor = await t.signUpAnonymous();

      for (const person of [unready, removed, outsider, w.editor, w.owner, visitor]) {
        await t.as(person);
        expect(await codeOf(deskBoard(t.rpc, study)), person.email).toBe('forbidden');
        expect(await codeOf(deskQueue(t.rpc, study)), person.email).toBe('forbidden');
      }
      await t.as(unready);
      expect(await t.value(`select public.reviewer_tasks()`)).toEqual([expect.objectContaining({ study })]);
    }));

  it('leaves the list once paused, and comes back when resumed', () =>
    inTx(async (t) => {
      const { w, value, study } = await setUp(t);
      const ayse = await reviewer(t, 'ayse@example.com');
      await join(t, ayse, value);
      await t.as(w.editor);
      await setStudyStatus(t.rpc, study, 'paused');
      await t.as(ayse);
      expect(await t.value(`select public.reviewer_tasks()`)).toEqual([]);
      await t.as(w.editor);
      await setStudyStatus(t.rpc, study, 'published');
      await t.as(ayse);
      expect(await t.value<unknown[]>(`select public.reviewer_tasks()`)).toHaveLength(1);
    }));
});
