/**
 * pnpm local:seed — the same made-up data on every laptop (docs/engineering/setup.md, "The same data on every laptop").
 *
 * It builds one organization, `demo`, with people in every role, a dataset from `samples/`, a panel of reviewers with
 * profiles, and studies in every state and for every audience, answered the way people answer them: through the same
 * wrappers and functions the apps call, acting as each person. So every screen has something to show: results by age and
 * gender (and a group too small to show), earnings of every state, flags in the staff queue, panel requests to approve.
 *
 * The data is made up and the same on every run (a seeded generator, fixed addresses). Nothing here is real: no
 * customer, no person, no file in a bucket, no model's name. A local stack only: the caller refuses any other address.
 * It is meant for an empty stack; one that has `demo` already is left as it is.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import {
  CONSENT_KINDS,
  CURRENT_CONSENTS,
  validateSpec,
  withPanelTerms,
  type AgeBand,
  type FormDefinition,
  type Profile,
} from '@hakemli/core';
import { saveConnection } from '../src/connections';
import { claimMemberships, inviteMember } from '../src/console';
import { beginImport, confirmFields, createDataset, getDataset, listFields } from '../src/datasets';
import { deskQueue, submitAnswers, undoAnswer, type DeskQueueTask } from '../src/desk';
import { runImport } from '../src/importer';
import { createStudyLink, openLink, setLinkTraits } from '../src/links';
import { createPanel, createPanelInvite } from '../src/panels';
import { acceptConsent, joinPanel, saveProfile, withdrawConsent } from '../src/reviewer';
import type { RpcClient } from '../src/rpc';
import { decideFlag, qualityQueue } from '../src/staff';
import { publishStudy, saveStudy, setStudyStatus } from '../src/studies';

export type SeedSummary = {
  already: boolean;
  /** The made-up addresses to sign in with (the code arrives at the local mail catcher), by what they are. */
  people: { email: string; what: string }[];
  /** Codes and the link token shown once at creation: only their hashes are stored. */
  panels: { name: string; mode: string; code: string }[];
  link: { study: string; token: string } | null;
};

const ORG = { slug: 'demo', name: 'Demo Şirketi' } as const;
const SAMPLE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples/destek-yanitlari.jsonl');

const OWNER = 'owner@example.com';
const reviewerEmail = (index: number): string => `reviewer${String(index + 1).padStart(2, '0')}@example.com`;
const MEMBERS = [
  { email: 'admin@example.com', role: 'admin' },
  { email: 'editor@example.com', role: 'editor' },
  { email: 'viewer@example.com', role: 'viewer' },
] as const;
const STAFF = 'ekip@example.com';

// Twenty reviewers on the İzmir panel, ready to work: age, gender, province (plate code), education, occupation.
// Chosen so that results by age and gender have groups of five or more (25-34, 35-44, women, men) and groups too small
// to show (18-24, 45-54, the other two genders).
type Seat = readonly [age: number, gender: Profile['gender'], city: string, education: Profile['education'], occupation: Profile['occupation']];
const REVIEWERS: readonly Seat[] = [
  [26, 'female', '35', 'bachelor', 'technology'],
  [27, 'male', '35', 'master', 'design'],
  [29, 'female', '06', 'bachelor', 'marketing_media'],
  [30, 'female', '34', 'bachelor', 'technology'],
  [31, 'male', '35', 'high_school', 'sales_service'],
  [33, 'female', '16', 'master', 'education'],
  [34, 'male', '35', 'bachelor', 'finance'],
  [36, 'male', '06', 'associate', 'manufacturing'],
  [38, 'female', '35', 'bachelor', 'health'],
  [39, 'male', '07', 'master', 'technology'],
  [41, 'female', '35', 'high_school', 'self_employed'],
  [42, 'female', '34', 'doctorate', 'education'],
  [44, 'male', '41', 'bachelor', 'public_sector'],
  [19, 'female', '35', 'high_school', 'student'],
  [21, 'male', '26', 'high_school', 'student'],
  [22, 'female', '35', 'bachelor', 'student'],
  [24, 'other', '34', 'bachelor', 'design'],
  [47, 'female', '35', 'master', 'health'],
  [50, 'male', '06', 'middle', 'retired'],
  [53, 'undisclosed', '16', 'primary', 'not_working'],
];
/** The three who also ask to join the panel that approves its members. */
const APPLICANTS = [17, 18, 19] as const;
/** Reviewers who answer only part of the panel study. */
const PARTIAL: ReadonlySet<number> = new Set([16, 17, 18, 19]);
const HURRIED = 3; // answers its first three tasks too fast
const SAME_SIDE = 7; // picks the item on the left, every time
const UNDOES = 11; // takes one answer back

const ANONYMOUS: readonly { age: AgeBand | null; gender: Profile['gender'] | null }[] = [
  { age: '25-34', gender: 'female' },
  { age: '25-34', gender: 'male' },
  { age: '25-34', gender: 'female' },
  { age: '25-34', gender: 'male' },
  { age: '25-34', gender: 'female' },
  { age: '18-24', gender: 'male' },
  { age: '18-24', gender: 'female' },
  { age: null, gender: null },
];

type Person = { id: string; email: string };

/** A small seeded generator: the same numbers on every run. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The database as each person sees it. Unlike the tests' transaction this commits as it goes, so the data stays; the
 * role and the token claims are set the way PostgREST sets them, and the wrappers call through `rpc`.
 */
class Session {
  constructor(private readonly client: pg.Client) {}

  readonly rpc: RpcClient = {
    rpc: async (fn, args = {}) => {
      if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Error('not a function name');
      const shape = await this.client.query<{ retset: boolean; names: string[] | null; types: string[] }>(
        `select p.proretset as retset, p.proargnames as names,
                array(select format_type(t, null) from unnest(p.proargtypes) t) as types
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`,
        [fn],
      );
      const found = shape.rows[0];
      if (!found) return { data: null, error: { code: 'PGRST202', message: 'no such function' } };
      const names = Object.keys(args);
      const values = names.map((name) => {
        const value = args[name];
        const type = found.types[(found.names ?? []).indexOf(name)];
        // pg would send a JavaScript array as a Postgres array literal; a jsonb argument wants JSON.
        return type === 'jsonb' && value !== null && value !== undefined ? JSON.stringify(value) : value;
      });
      const call = `public.${fn}(${names.map((name, i) => `${name} => $${i + 1}`).join(', ')})`;
      try {
        const result = found.retset ? await this.client.query(`select * from ${call}`, values) : await this.client.query(`select ${call} as value`, values);
        const data: unknown = found.retset ? result.rows : (result.rows[0]?.value ?? null);
        // PostgREST answers in JSON: a timestamp arrives as text, not as a Date.
        return { data: data === null ? null : JSON.parse(JSON.stringify(data)), error: null };
      } catch (error) {
        // The wrappers keep only the kind of a refusal; the database's own words are what tells what went wrong here.
        console.error(`  ${fn} refused: ${(error as Error).message}`);
        return { data: null, error: { code: (error as { code?: string }).code, message: (error as Error).message } };
      }
    },
  };

  /** As the database owner, to arrange what no one may do for themselves. */
  async admin(): Promise<void> {
    await this.client.query('reset role');
    await this.client.query(`select set_config('request.jwt.claims', '', false)`);
  }

  async as(person: Person): Promise<void> {
    await this.client.query('reset role');
    await this.client.query('set role authenticated');
    await this.client.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: person.id, email: person.email, role: 'authenticated' })]);
  }

  async rows<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.client.query(text, params)).rows as T[];
  }

  async value<T = unknown>(text: string, params: unknown[] = []): Promise<T> {
    const result = await this.client.query({ text, values: params, rowMode: 'array' });
    return (result.rows[0] as unknown[] | undefined)?.[0] as T;
  }

  /**
   * Lets `seconds` have passed for a person since they were given their tasks and since their last answer, as the desk
   * measures how long an answer took. Without it every answer would be too fast, and flagged.
   */
  async lapse(person: Person, seconds: number): Promise<void> {
    await this.admin();
    await this.rows(
      `update public.assignments set issued_at = issued_at - make_interval(secs => $2), answered_at = answered_at - make_interval(secs => $2) where user_id = $1`,
      [person.id, seconds],
    );
    await this.as(person);
  }

  private usersColumns: Promise<Set<string>> | null = null;

  /** The columns Auth has on its users in this database: its own stack has more than the tests' stand-in for it. */
  private async columnsOf(table: 'users' | 'identities'): Promise<Set<string>> {
    const rows = await this.rows<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'auth' and table_name = $1`, [table]);
    return new Set(rows.map((row) => row.column_name));
  }

  /**
   * An account, as Auth makes one on a first sign-in, so the person can sign in with the address afterwards. One that
   * exists is kept as it is, so a laptop that has tried the product already (`owner@example.com`) keeps its account and
   * gains this data. `door` is the reviewer door's mark (0020): the sign-up gate lets those in while `reviewer_signup` is
   * open; an invited address passes without it.
   */
  async account(email: string | null, { door = false, anonymous = false }: { door?: boolean; anonymous?: boolean } = {}): Promise<Person> {
    await this.admin();
    if (email) {
      const existing = await this.value<string | undefined>(`select id from auth.users where lower(email) = lower($1) and not coalesce(is_anonymous, false)`, [email]);
      if (existing) return { id: existing, email };
    }
    this.usersColumns ??= this.columnsOf('users');
    const have = await this.usersColumns;
    // [column, value, cast]
    const wanted: [string, unknown, string][] = [
      // Auth's own users table has no default for the id: Auth makes it.
      ['id', randomUUID(), 'uuid'],
      ['email', email, 'text'],
      ['is_anonymous', anonymous, 'boolean'],
      ['raw_user_meta_data', JSON.stringify(door ? { door: 'reviewer' } : {}), 'jsonb'],
      ['raw_app_meta_data', JSON.stringify(anonymous ? {} : { provider: 'email', providers: ['email'] }), 'jsonb'],
      ['instance_id', '00000000-0000-0000-0000-000000000000', 'uuid'],
      ['aud', 'authenticated', 'text'],
      ['role', 'authenticated', 'text'],
      // Auth reads these as text, never as null.
      ['confirmation_token', '', 'text'],
      ['recovery_token', '', 'text'],
      ['email_change_token_new', '', 'text'],
      ['email_change', '', 'text'],
    ];
    const used = wanted.filter(([name]) => have.has(name));
    // Set by the database's clock; Auth's own table has no default for them.
    const stamped = ['email_confirmed_at', 'created_at', 'updated_at'].filter((name) => have.has(name) && (name !== 'email_confirmed_at' || email !== null));
    const id = await this.value<string>(
      `insert into auth.users (${[...used.map(([name]) => name), ...stamped].join(', ')})
       values (${[...used.map(([, , cast], i) => `$${i + 1}::${cast}`), ...stamped.map(() => 'now()')].join(', ')}) returning id`,
      used.map(([, value]) => value),
    );
    if (email !== null && !anonymous && (await this.columnsOf('identities')).size > 0) {
      await this.rows(
        `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         values ($1::text, $2::uuid, $3::jsonb, 'email', now(), now(), now())`,
        [id, id, JSON.stringify({ sub: id, email, email_verified: true, phone_verified: false })],
      );
    }
    return { id, email: email ?? '' };
  }
}

export async function seed(client: pg.Client): Promise<SeedSummary> {
  const s = new Session(client);
  const summary: SeedSummary = { already: false, people: [], panels: [], link: null };

  // Done when the organization has its studies. One made and nothing more is a start that stopped early: it goes on.
  const known = await s.value<string | undefined>(`select id from public.organizations where slug = $1`, [ORG.slug]);
  if (known && (await s.value<number>(`select count(*)::int from public.studies where org_id = $1`, [known])) > 0) {
    summary.already = true;
    return summary;
  }

  const random = generator(20261124);
  const step = (text: string) => console.log(`  ${text}`);

  // Reviewer sign-up and public tests are open on a laptop (D-046); the made-up reviewers and visitors need them.
  for (const key of ['reviewer_signup', 'public_tests']) await client.query(`select public.ops_setting_set($1, $2)`, [key, 'open']);

  // ── the organization and its people, the way the console makes them: an invitation, then a first sign-in ──────────────
  step('organization and members');
  const org = known ?? (await s.value<string>(`select public.ops_org_create($1, $2, $3)`, [ORG.slug, ORG.name, OWNER]));
  const owner = await s.account(OWNER);
  await s.as(owner);
  await claimMemberships(s.rpc);
  for (const member of MEMBERS) await inviteMember(s.rpc, org, member.email, member.role);
  const byRole: Partial<Record<(typeof MEMBERS)[number]['role'], Person>> = {};
  for (const member of MEMBERS) {
    const person = await s.account(member.email);
    await s.as(person);
    await claimMemberships(s.rpc);
    byRole[member.role] = person;
  }
  const editor = byRole.editor!;
  const viewer = byRole.viewer!;
  const staff = await s.account(STAFF, { door: true });
  await s.admin();
  await client.query(`select public.ops_staff_add($1)`, [STAFF]);

  // ── data: a connection (nothing is read from it for text), a dataset from the made-up manifest ──────────────────────
  step('dataset');
  await s.as(editor);
  const connection = await saveConnection(s.rpc, org, { name: 'Örnek bağlantı', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const datasetId = await createDataset(s.rpc, org, connection, 'Destek yanıtları');
  const bytes = new Uint8Array(readFileSync(SAMPLE));
  const importId = await beginImport(s.rpc, datasetId, { label: 'Örnek veri', source: 'upload', sourceRef: 'destek-yanitlari.jsonl', sourceSize: bytes.length });
  await runImport(s.rpc, importId, async (offset, length) => bytes.subarray(offset, offset + length));
  const fields = await listFields(s.rpc, datasetId);
  await confirmFields(s.rpc, datasetId, fields.map(({ key, type, visibility, label }) => ({ key, type, visibility, label })));
  const dataset = (await getDataset(s.rpc, datasetId))!.slug;

  // ── panels ──────────────────────────────────────────────────────────────────────────────────────────────────────
  step('panels');
  const izmir = await createPanel(s.rpc, org, { name: 'İzmir paneli', joinMode: 'code' });
  const ankara = await createPanel(s.rpc, org, { name: 'Ankara paneli', joinMode: 'request' });
  const izmirCode = (await createPanelInvite(s.rpc, izmir.id, { maxUses: null, days: null })).code;
  const ankaraCode = (await createPanelInvite(s.rpc, ankara.id, { maxUses: null, days: null })).code;
  summary.panels.push({ name: 'İzmir paneli', mode: 'code', code: izmirCode }, { name: 'Ankara paneli', mode: 'request', code: ankaraCode });

  // ── reviewers: twenty ready on the İzmir panel, and three others at other points of the way in ─────────────────────
  step('reviewers');
  const year = new Date().getUTCFullYear();
  const reviewers: Person[] = [];
  const ready = async (person: Person, profile: Profile) => {
    await s.as(person);
    for (const kind of CONSENT_KINDS) await acceptConsent(s.rpc, kind, CURRENT_CONSENTS[kind]);
    await saveProfile(s.rpc, profile);
  };
  for (const [i, [age, gender, city, education, occupation]] of REVIEWERS.entries()) {
    const person = await s.account(`reviewer${String(i + 1).padStart(2, '0')}@example.com`, { door: true });
    await ready(person, { birthYear: year - age, gender, city: city as Profile['city'], education, occupation });
    await joinPanel(s.rpc, izmirCode);
    reviewers.push(person);
  }
  for (const i of APPLICANTS) {
    await s.as(reviewers[i]!);
    await joinPanel(s.rpc, ankaraCode);
  }
  await s.account('new.reviewer@example.com', { door: true });
  const consented = await s.account('consented.reviewer@example.com', { door: true });
  await s.as(consented);
  for (const kind of CONSENT_KINDS) await acceptConsent(s.rpc, kind, CURRENT_CONSENTS[kind]);
  const withdrawn = await s.account('withdrawn.reviewer@example.com', { door: true });
  await ready(withdrawn, { birthYear: year - 28, gender: 'female', city: '35', education: 'bachelor', occupation: 'technology' });
  await joinPanel(s.rpc, izmirCode);
  await withdrawConsent(s.rpc, 'demographics');

  // ── studies ─────────────────────────────────────────────────────────────────────────────────────────────────────
  step('studies');
  const make = async (spec: Record<string, unknown>, status: 'draft' | 'published' | 'paused' | 'closed' = 'published'): Promise<string> => {
    const checked = validateSpec(spec);
    if (!checked.ok) throw new Error(`the seed's own study is invalid: ${JSON.stringify(checked.problems)}`);
    const form: FormDefinition = checked.form;
    await s.as(editor);
    const id = await saveStudy(s.rpc, org, { spec: withPanelTerms(spec, form), form });
    if (status === 'draft') return id;
    await publishStudy(s.rpc, id);
    if (status !== 'published') await setStudyStatus(s.rpc, id, status);
    return id;
  };
  const PAIRED = { dataset, slice: {}, form: { preset: 'ab_tie' }, pairing: { compare: ['model-a', 'model-b'] } };
  const SINGLE = { dataset, slice: {}, form: { preset: 'binary' } };
  const internalPairs = await make({ ...PAIRED, name: 'Destek yanıtları: A/B (iç ekip)', responses_per_task: 2 });
  await make({ ...SINGLE, name: 'Yanıt kalitesi (taslak)' }, 'draft');
  const panelPairs = await make({ ...PAIRED, name: 'Destek yanıtları: A/B (panel)', audience: { kind: 'panel', panel: izmir.slug }, responses_per_task: 20 });
  const linked = await make({ ...SINGLE, name: 'Açık test: yanıt iyi mi?', audience: { kind: 'link' }, responses_per_task: 12 });
  const lastWeek = await make({ ...SINGLE, name: 'Geçen haftanın değerlendirmesi', responses_per_task: 1 });
  await make({ ...SINGLE, name: 'Duraklatılmış çalışma', responses_per_task: 1 }, 'paused');

  // ── answers ─────────────────────────────────────────────────────────────────────────────────────────────────────
  step('answers of the team');
  const queueOf = async (person: Person, study: string): Promise<DeskQueueTask[]> => {
    await s.as(person);
    return deskQueue(s.rpc, study, { limit: 50 });
  };
  /** Answers `tasks` of the person's queue, each taking its time except the first `hurried`. */
  const answer = async (person: Person, study: string, tasks: number, pick: (task: DeskQueueTask, index: number) => Record<string, string>, hurried = 0) => {
    const queue = await queueOf(person, study);
    for (const [index, task] of queue.slice(0, tasks).entries()) {
      if (index >= hurried) await s.lapse(person, 45);
      await submitAnswers(s.rpc, task.task, pick(task, index));
    }
    return queue;
  };
  // One person's picks between two items. The side an item is shown on is the database's own coin toss, so left to
  // chance a person would now and then pick one side eleven times in twelve and be flagged by the quality rule (0026).
  // Only the person who is meant to be flagged is: nobody else takes more than eight of one side; a tie is not a side.
  const prefer = (chance: number) => {
    const sides = { left: 0, right: 0 };
    return (task: DeskQueueTask): Record<string, string> => {
      const roll = random();
      let better = roll < chance ? 'a' : roll < chance + (1 - chance) * 0.75 ? 'b' : 'tie';
      if (better !== 'tie') {
        const side = (better === 'a') === (task.presented === 'ab') ? 'left' : 'right';
        if (sides[side] >= 8) better = 'tie';
        else sides[side] += 1;
      }
      return { better };
    };
  };
  await answer(editor, internalPairs, 12, prefer(0.65));
  await answer(viewer, internalPairs, 12, prefer(0.5));
  await answer(owner, internalPairs, 5, prefer(0.7));
  // A closed study takes no more answers: it is answered first, then closed.
  await answer(editor, lastWeek, 8, () => ({ verdict: random() < 0.6 ? 'good' : 'bad' }));
  await s.as(editor);
  await setStudyStatus(s.rpc, lastWeek, 'closed');

  step('answers of the panel');
  const chance = (age: number) => (age < 25 ? 0.8 : age < 45 ? 0.6 : 0.4);
  for (const [i, person] of reviewers.entries()) {
    const age = REVIEWERS[i]![0];
    const tasks = PARTIAL.has(i) ? 5 : 12;
    const hurried = i === HURRIED ? 3 : 0;
    if (i === SAME_SIDE) await answer(person, panelPairs, tasks, (task) => ({ better: task.presented === 'ab' ? 'a' : 'b' }));
    else if (i === UNDOES) {
      const queue = await answer(person, panelPairs, tasks, prefer(chance(age)));
      await undoAnswer(s.rpc, queue[0]!.task);
    } else await answer(person, panelPairs, tasks, prefer(chance(age)), hurried);
  }

  step('answers to the public link');
  await s.as(editor);
  const link = await createStudyLink(s.rpc, linked, null);
  summary.link = { study: linked, token: link.token };
  const verdict = (): Record<string, string> => ({ verdict: random() < 0.7 ? 'good' : 'bad' });
  for (const traits of ANONYMOUS) {
    const visitor = await s.account(null, { anonymous: true });
    await s.as(visitor);
    await openLink(s.rpc, link.token);
    if (traits.age || traits.gender) await setLinkTraits(s.rpc, linked, traits);
    await answer(visitor, linked, 6, verdict);
  }
  for (const person of reviewers.slice(0, 3)) {
    await s.as(person);
    await openLink(s.rpc, link.token);
    await answer(person, linked, 6, verdict);
  }

  // ── staff: decide some of the flags, leave the rest open; earnings of every state ──────────────────────────────────
  step('flags and earnings');
  await s.as(staff);
  const flags = await qualityQueue(s.rpc);
  const hurriedFlags = flags.filter((flag) => flag.kind === 'too_fast' && flag.reviewer === reviewerEmail(HURRIED));
  if (hurriedFlags[0]) await decideFlag(s.rpc, hurriedFlags[0].id, 'dismissed');
  if (hurriedFlags[1]) await decideFlag(s.rpc, hurriedFlags[1].id, 'confirmed');

  // An earning is payable seven days after the answer; let that have passed for every second reviewer's.
  await s.admin();
  await s.rows(`update public.earnings set payable_at = now() - interval '1 day' where state = 'pending' and user_id = any($1::uuid[])`, [reviewers.filter((_, i) => i % 2 === 0).map((p) => p.id)]);

  // ── what the person who set it up needs to know ─────────────────────────────────────────────────────────────────
  await s.admin();
  summary.people.push(
    { email: OWNER, what: 'owner of Demo Şirketi' },
    ...MEMBERS.map((m) => ({ email: m.email, what: `${m.role} of Demo Şirketi` })),
    { email: STAFF, what: 'our staff: /ops' },
    { email: reviewerEmail(0), what: 'a ready reviewer on the İzmir panel (reviewer01 to reviewer20)' },
    { email: 'new.reviewer@example.com', what: 'a reviewer with no profile yet: /r/basla' },
    { email: 'consented.reviewer@example.com', what: 'a reviewer with the consents given and no profile' },
    { email: 'withdrawn.reviewer@example.com', what: 'a reviewer who withdrew the consent to the profile' },
  );
  return summary;
}

