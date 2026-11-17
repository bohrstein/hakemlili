import { describe, expect, it } from 'vitest';
import { insightRows, parseSnapshot, snapshotQuestion, validateSpec, type ResultsSnapshot } from '@hakemli/core';
import { hashToken, newToken, open, seal } from '@hakemli/core/node';
import { saveConnection } from '../../src/connections';
import { beginImport, createDataset } from '../../src/datasets';
import { deskQueue, submitAnswers } from '../../src/desk';
import { runImport } from '../../src/importer';
import { insight } from '../../src/insights';
import { createShareLink, listReports, openShared, publishReport } from '../../src/reports';
import { DbError } from '../../src/rpc';
import { publishStudy, saveStudy } from '../../src/studies';
import { inTx, type Person, type Tx } from '../../test/helpers';

const KEY = Buffer.alloc(32, 7).toString('base64');
const text = (value: string) => [{ type: 'text', text: value }];
const ITEMS = ['ugc', 'ugc', 'product', 'product'].map((family, i) => ({ id: `s-${i + 1}`, variant: i % 2 ? 'model-b' : 'model-a', output: text(String(i)), fields: { family } }));

type World = { org: string; editor: Person; viewer: Person; study: string; form: ReturnType<typeof validateSpec> & { ok: true } };

async function world(t: Tx): Promise<World> {
  await t.admin();
  const org = await t.org('acme');
  const editor = await t.memberOf(org, 'editor@acme.test', 'editor');
  const viewer = await t.memberOf(org, 'viewer@acme.test', 'viewer');
  await t.as(editor);
  const connection = await saveConnection(t.rpc, org, { name: 'Videos', bucket: 'example-bucket', region: 'eu-central-1', prefix: 'exports', roleArn: null });
  const dataset = await createDataset(t.rpc, org, connection, 'Videos');
  const bytes = new TextEncoder().encode(`${ITEMS.map((item) => JSON.stringify(item)).join('\n')}\n`);
  const run = await beginImport(t.rpc, dataset, { label: 'Kasım', source: 'upload', sourceRef: 'm.jsonl', sourceSize: bytes.length });
  await runImport(t.rpc, run, async (offset, length) => bytes.subarray(offset, offset + length));
  const spec = { name: 'İyi mi', dataset: 'videos', seed: 's', slice: {}, form: { preset: 'binary' } };
  const form = validateSpec(spec);
  if (!form.ok) throw new Error(JSON.stringify(form.problems));
  const study = await saveStudy(t.rpc, org, { spec, form: form.form });
  await publishStudy(t.rpc, study);
  return { org, editor, viewer, study, form };
}

/** The viewer answers the tasks whose item is in `ids`. */
async function answer(t: Tx, w: World, verdicts: Record<string, 'good' | 'bad'>) {
  await t.as(w.viewer);
  await deskQueue(t.rpc, w.study, { limit: 50 });
  await t.admin();
  const tasks = await t.rows<{ id: string; item: string }>(
    `select t.id, i.external_id as item from public.tasks t join public.task_items ti on ti.task_id = t.id join public.items i on i.id = ti.item_id where t.study_id = $1`,
    [w.study],
  );
  await t.as(w.viewer);
  for (const task of tasks) {
    const verdict = verdicts[task.item];
    if (verdict) await submitAnswers(t.rpc, task.id, { verdict });
  }
}

/** What the web server does to freeze a view: ask the database now, keep the counts, seal them. */
async function freeze(t: Tx, w: World): Promise<{ snapshot: ResultsSnapshot; sealed: string }> {
  await t.as(w.editor);
  const question = w.form.form.questions[0];
  if (!question) throw new Error('no question');
  const overall = await insight(t.rpc, { study: w.study, question: question.key, measure: 'share' });
  const breakdown = await insight(t.rpc, { study: w.study, question: question.key, measure: 'share', by: ['field:family'] });
  const snapshot: ResultsSnapshot = {
    version: 1,
    study: { id: w.study, name: 'İyi mi', layout: 'single' },
    view: { by: 'field:family', filters: {} },
    dimensions: { 'field:family': 'family' },
    frozenAt: new Date().toISOString(),
    questions: [snapshotQuestion(question, 'single', { overall: overall.rows, breakdown: breakdown.rows, spread: null })],
  };
  return { snapshot, sealed: seal(JSON.stringify(snapshot), `${w.org}/sonuc-kasim`, KEY) };
}

const code = async (promise: Promise<unknown>) => promise.then(() => null, (error: unknown) => (error instanceof DbError ? error.code : String(error)));

describe('frozen snapshots (0010)', () => {
  it('keeps what a link shows as it was frozen, while the live results move on', () =>
    inTx(async (t) => {
      const w = await world(t);
      await answer(t, w, { 's-1': 'good', 's-2': 'bad' });
      const { snapshot, sealed } = await freeze(t, w);
      const id = await publishReport(t.rpc, w.org, { slug: 'sonuc-kasim', title: 'Kasım sonuçları', sealed, scriptHashes: [], sizeBytes: 100, connectionId: null, keys: [], studyId: w.study, kind: 'snapshot' });
      const token = newToken();
      await createShareLink(t.rpc, id, { tokenHash: hashToken(token), recipient: 'Ayşe', days: 7 });

      // Two more answers arrive after the freeze.
      await answer(t, w, { 's-3': 'good', 's-4': 'good' });
      await t.as(w.editor);
      const live = await insight(t.rpc, { study: w.study, question: 'verdict', measure: 'share' });
      expect(live.rows[0]?.n).toBe(4);

      await t.anon();
      const opened = await openShared(t.rpc, token);
      expect(opened?.kind).toBe('snapshot');
      const frozen = parseSnapshot(JSON.parse(open(opened?.sealed ?? '', `${w.org}/${opened?.slug}`, KEY)));
      expect(frozen).toEqual(snapshot);
      expect(frozen?.questions[0]?.overall).toEqual({ group: {}, n: 2, counts: { good: 1, bad: 1 } });
      expect(insightRows('share', [frozen?.questions[0]?.overall as never])[0]?.value).toEqual({ good: 0.5, bad: 0.5 });
      expect(frozen?.questions[0]?.breakdown).toEqual([{ group: { 'field:family': 'ugc' }, n: 2, counts: { good: 1, bad: 1 } }]);
    }));

  it('takes a snapshot only for a study of the organization, with no media and no script, and lists it under its study', () =>
    inTx(async (t) => {
      const w = await world(t);
      await t.as(w.editor);
      const base = { slug: 'sonuc-kasim', title: 'Kasım sonuçları', sealed: 'c2VhbGVk', scriptHashes: [] as string[], sizeBytes: 100, connectionId: null, keys: [] as string[], kind: 'snapshot' as const };
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: null }))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: w.study, scriptHashes: [`sha256-${'A'.repeat(43)}=`] }))).toBe('invalid');
      const connection = await t.value<string>(`select id from public.connections where org_id = $1`, [w.org]);
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: w.study, connectionId: connection }))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: w.study, connectionId: connection, keys: ['exports/a.mp4'] }))).toBe('invalid');
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: w.study, kind: 'pdf' as never }))).toBe('invalid');
      await t.as(w.viewer);
      expect(await code(publishReport(t.rpc, w.org, { ...base, studyId: w.study }))).toBe('forbidden');

      await t.as(w.editor);
      const id = await publishReport(t.rpc, w.org, { ...base, studyId: w.study });
      await t.as(w.viewer);
      const [listed] = await listReports(t.rpc, w.org);
      expect(listed).toMatchObject({ id, kind: 'snapshot', studyId: w.study, studyName: 'İyi mi', media: 0, scripts: 0, connection: null });
      // An uploaded report still names no study.
      await t.as(w.editor);
      await publishReport(t.rpc, w.org, { ...base, slug: 'yuklenen', kind: 'html', studyId: null });
      const reports = await listReports(t.rpc, w.org);
      expect(reports.find((report) => report.slug === 'yuklenen')).toMatchObject({ kind: 'html', studyName: null });
    }));
});
