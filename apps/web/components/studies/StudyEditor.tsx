'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  OFFERED_PRESETS,
  PRESETS,
  SET_SIZES,
  SPEC_LIMITS,
  estimateSeconds,
  formOverrides,
  formWarnings,
  isLocale,
  isOffered,
  keysPerTask,
  ownCount,
  presetForm,
  problemsUnder,
  resolveForm,
  startingSpec,
  studyMinutes,
  suggestForm,
  suggestedPair,
  suggestedSet,
  validateSpec,
  withPanelTerms,
  type FormDefinition,
  type Layout,
  type Locale,
  type Pairing,
  type PresetKey,
  type StudyProblem,
} from '@hakemli/core';
import {
  DbError,
  listFields,
  listItems,
  listSlices,
  listVariants,
  previewStudy,
  publishStudy,
  saveStudy,
  validateStudy,
  type DatasetSummary,
  type Membership,
  type PanelSummary,
  type StudyRecord,
} from '@hakemli/db';
import { ArrowLeftIcon, Badge, Button, CaretDownIcon, DataSquare, Dialog, EmptyState, Field, Input, SectionTitle, Segmented, Select, Tiles, buttonClass, cn, useToast, type DataColor } from '@hakemli/ui';
import { PageTitle } from '@/components/page/PageTitle';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { FormEditor } from './FormEditor';
import { PreviewPanel } from './PreviewPanel';
import { useDuration, usePresetName, useProblemWords } from './words';
import { useSettled, useStable } from './useStable';

type Spec = Record<string, unknown>;

// Keys' names, the same in every language.
const PREVIEW_KEY = 'P';
const PREVIEW_TASKS = 12;

const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** The variants a pairing names, or none. */
const compareOf = (pairing: unknown): string[] => (object(pairing) && Array.isArray(pairing.compare) ? pairing.compare.filter((v): v is string => typeof v === 'string') : []);
const today = () => new Date().toISOString().slice(0, 10);
const tileOf = (preset: PresetKey, layout: Layout) => `${preset}:${layout}` as const;
type TileValue = ReturnType<typeof tileOf>;

/** Every preset the editor offers (D-050) with each of its layouts. */
const TILES: { preset: PresetKey; layout: Layout }[] = OFFERED_PRESETS.flatMap((preset) => PRESETS[preset].layouts.map((layout) => ({ preset, layout })));

function readForm(spec: Spec): FormDefinition | null {
  const language = isLocale(spec.language) ? spec.language : 'tr';
  const resolved = spec.form === undefined ? null : resolveForm(spec.form, { locale: language });
  return resolved?.ok ? resolved.form : null;
}

/** A spec without a key, or with it changed. `undefined` removes the key, so the copied document stays short. */
function withKey(spec: Spec, key: string, value: unknown): Spec {
  const next = { ...spec };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

/**
 * A study being set up (docs/product/studies.md, "Spec"; D-050): three layers that open and close, name and data, form,
 * and who answers, and last, before publishing, the desk as a reviewer would see it on the company's own items beside
 * what the choices make. The page edits one document, the spec, which is what is saved (the command line and agents
 * copy and paste it, the page does not); a form is edited whole and written into the spec as the preset and what
 * differs from it (`formOverrides`). How answers are collected (mode, answers per task, groups, seed) is not set here:
 * a spec that names them keeps them. Core checks the spec at once; the database answers what needs the data a moment
 * after the last change.
 */
export function StudyEditor({ org, viewer, datasets, panels, study, initialSpec }: { org: Membership; viewer: string; datasets: DatasetSummary[]; panels: PanelSummary[]; study: StudyRecord | null; initialSpec: Spec | null }) {
  const t = useTranslations('studies.editor');
  const tStudies = useTranslations('studies');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const queries = useQueryClient();
  const toast = useToast();
  const presetName = usePresetName();
  const duration = useDuration();
  const words = useProblemWords();

  const firstDataset = datasets.find((dataset) => dataset.itemCount > 0) ?? datasets[0];
  const [spec, setSpecState] = useState<Spec>(() => {
    if (initialSpec) return initialSpec;
    const start = startingSpec({ dataset: firstDataset?.slug ?? '', language: isLocale(locale) ? locale : 'tr', seed: today() });
    // Named from the start, as it will be named until someone writes a name: an empty name is a problem to nobody yet.
    const name = [firstDataset?.name, presetName(String((start.form as { preset: string }).preset))].filter(Boolean).join(' · ');
    return { ...start, name: name.slice(0, SPEC_LIMITS.nameLength) };
  });
  const [form, setFormState] = useState<FormDefinition | null>(() => readForm(spec));
  // A new study is named after its data and form until someone writes a name; a copy or a draft keeps its own.
  const [nameFollows, setNameFollows] = useState(initialSpec === null);
  // A form someone chose or edited is theirs: the suggestion from the data no longer replaces it.
  const [formChosen, setFormChosen] = useState(initialSpec !== null);
  const [saved, setSaved] = useState<Spec | null>(study ? study.spec : null);
  const [studyId, setStudyId] = useState<string | null>(study?.id ?? null);
  const [publishing, setPublishing] = useState(false);
  const [fullPreview, setFullPreview] = useState(false);
  // The page's layers (D-050): name and data first, then the form, then who answers; only the first is open at first.
  const [open, setOpen] = useState<readonly boolean[]>([true, false, false]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const toggle = (layer: number) => setOpen((current) => current.map((value, index) => (index === layer ? !value : value)));
  const advance = (layer: number) => {
    setOpen((current) => current.map((value, index) => (index === layer ? false : index === layer + 1 ? true : value)));
    // The next layer's header comes to the top once it has opened.
    requestAnimationFrame(() => document.getElementById(`study-layer-${layer + 1}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };

  const language: Locale = isLocale(spec.language) ? spec.language : 'tr';
  const dataset = datasets.find((d) => d.slug === spec.dataset) ?? null;
  const datasetId = dataset?.id ?? null;

  const variants = useQuery({ queryKey: ['variants', datasetId], queryFn: () => listVariants(browserSupabase(), datasetId as string), enabled: datasetId !== null });
  const slices = useQuery({ queryKey: ['slices', datasetId], queryFn: () => listSlices(browserSupabase(), datasetId as string), enabled: datasetId !== null });
  const fields = useQuery({ queryKey: ['fields', datasetId], queryFn: () => listFields(browserSupabase(), datasetId as string), enabled: datasetId !== null });

  // What the data suggests (P1A-07): two variants sharing cases make an A/B study. How many cases they share is the
  // number of pair tasks a dry run makes of the whole dataset.
  const suggestion = useQuery({
    queryKey: ['study-suggestion', org.id, datasetId],
    enabled: dataset !== null,
    queryFn: async () => {
      const slug = dataset?.slug as string;
      const supabase = browserSupabase();
      const [found, sample] = await Promise.all([listVariants(supabase, datasetId as string), listItems(supabase, datasetId as string, { limit: 50 })]);
      const pair = suggestedPair(found);
      const set = suggestedSet(found, SET_SIZES.min);
      // How many cases the pair share, and how many have every variant of the set: the tasks a dry run makes of each.
      const casesOf = async (preset: PresetKey, layout: Layout, compare: string[]) => {
        const probe = presetForm(preset, { locale: 'tr', layout, ...(layout === 'set' ? { size: compare.length } : {}) });
        const dry = await validateStudy(supabase, org.id, { name: slug, dataset: slug, slice: {}, form: formOverrides(probe, { locale: 'tr' }), pairing: { compare } }, probe);
        return dry.ok ? dry.tasks : 0;
      };
      const [sharedCases, setCases] = await Promise.all([pair ? casesOf('ab', 'pair', pair) : null, set ? casesOf('ranking', 'set', set) : null]);
      const roles = [...new Set(sample.flatMap((item) => item.parts.filter((part) => part.slot === 'input' && part.role !== null).map((part) => part.role as string)))];
      return { dataset: slug, sharedCases, setCases, pair, set, roles, suggestion: suggestForm({ variants: found, sharedCases, setCases, roles }) };
    },
  });

  /** Every change to the spec goes through here, so a name that follows the data and form stays in step. */
  const update = useCallback(
    (change: (current: Spec) => Spec, nextForm?: FormDefinition | null) => {
      setSpecState((current) => {
        const next = change(current);
        if (!nameFollows) return next;
        const source = datasets.find((d) => d.slug === next.dataset);
        const shownForm = nextForm === undefined ? form : nextForm;
        const parts = [source?.name, shownForm ? presetName(shownForm.preset) : null].filter(Boolean);
        return { ...next, name: parts.join(' · ').slice(0, SPEC_LIMITS.nameLength) };
      });
    },
    [nameFollows, datasets, form, presetName],
  );

  const editForm = useCallback(
    (next: FormDefinition, { chosen = true }: { chosen?: boolean } = {}) => {
      setFormState(next);
      if (chosen) setFormChosen(true);
      update((current) => withKey(current, 'form', formOverrides(next, { locale: isLocale(current.language) ? current.language : 'tr' })), next);
    },
    [update],
  );

  /** A new form from a preset. Companion questions and what the form shows carry over; a pair gets its variants. */
  const choose = useCallback(
    (preset: PresetKey, layout: Layout, { pairing, chosen = true }: { pairing?: Pairing; chosen?: boolean } = {}) => {
      // A set shows the variants it compares: the ones already named when they are enough, else the three largest (the
      // fewer the variants, the more cases have them all; more are one click away).
      const named = object(spec.pairing) && Array.isArray((spec.pairing as { compare?: unknown }).compare) ? ((spec.pairing as { compare: string[] }).compare) : [];
      const shown = layout === 'set' ? (named.length >= SET_SIZES.min ? named : suggestedSet(variants.data ?? [], SET_SIZES.min)) : null;
      const base = presetForm(preset, { locale: language, layout, ...(shown ? { size: shown.length } : {}) });
      const companions = form ? form.questions.slice(ownCount(form)).filter((q) => q.type !== PRESETS[preset].own.type) : [];
      const next: FormDefinition = { ...base, questions: [...base.questions, ...companions], show: form?.show ?? base.show, behaviour: form?.behaviour ?? base.behaviour };
      setFormState(next);
      if (chosen) setFormChosen(true);
      const fallback = suggestedPair(variants.data ?? []);
      update((current) => {
        const kept = object(current.pairing) ? (current.pairing as Pairing) : undefined;
        // A pair keeps a pairing of two (or every two); three names are a set's and no pair's.
        const keptPair = kept && (!('compare' in kept) || kept.compare.length === 2) ? kept : undefined;
        const pairs = layout === 'pair' ? (pairing ?? keptPair ?? (fallback ? { compare: fallback } : undefined)) : layout === 'set' && shown ? { compare: shown } : undefined;
        return withKey(withKey(current, 'form', formOverrides(next, { locale: language })), 'pairing', pairs);
      }, next);
    },
    [form, language, update, variants.data, spec.pairing],
  );

  /** The variants a set shows, in slot order. A new number of them makes the form over for that many, keeping its words. */
  const setCompare = useCallback(
    (next: string[]) => {
      if (!form || form.layout !== 'set') return;
      // The hidden reference stays while it is still among the variants shown.
      const hidden = object(spec.pairing) ? (spec.pairing as { hidden_reference?: unknown }).hidden_reference : undefined;
      const pairs = typeof hidden === 'string' && next.includes(hidden) ? { compare: next, hidden_reference: hidden } : { compare: next };
      if (next.length === form.size) {
        update((current) => withKey(current, 'pairing', pairs));
        return;
      }
      const base = presetForm(form.preset, { locale: language, layout: 'set', size: next.length });
      const own = ownCount(form);
      const questions = [...base.questions.map((question, index) => ({ ...question, key: form.questions[index]?.key ?? question.key, label: form.questions[index]?.label ?? question.label })), ...form.questions.slice(own)];
      const resized: FormDefinition = { ...form, size: next.length, questions: questions as FormDefinition['questions'] };
      setFormState(resized);
      update((current) => withKey(withKey(current, 'form', formOverrides(resized, { locale: language })), 'pairing', pairs), resized);
    },
    [form, language, update, spec.pairing],
  );

  /** The variant hidden among the items as the reference, or none. */
  const setHidden = useCallback(
    (variant: string) => update((current) => withKey(current, 'pairing', { compare: compareOf(current.pairing), ...(variant ? { hidden_reference: variant } : {}) })),
    [update],
  );

  // The suggestion is taken once per dataset, and only while nobody has chosen a form.
  const suggestedFor = useRef<string | null>(null);
  useEffect(() => {
    const found = suggestion.data;
    if (!found || formChosen || found.dataset !== spec.dataset || suggestedFor.current === found.dataset) return;
    suggestedFor.current = found.dataset;
    choose(found.suggestion.preset, found.suggestion.layout, { pairing: found.suggestion.pairing, chosen: false });
  }, [suggestion.data, formChosen, spec.dataset, choose]);

  // A pair needs two variants; when its dataset's variants arrive and none are named, the two largest are. A set
  // takes as many as its form shows, the largest ones.
  useEffect(() => {
    if (!form || form.layout === 'single' || object(spec.pairing)) return;
    const found = form.layout === 'pair' ? suggestedPair(variants.data ?? []) : suggestedSet(variants.data ?? [], form.size ?? SET_SIZES.min);
    if (found && (form.layout === 'pair' || found.length === form.size)) update((current) => withKey(current, 'pairing', { compare: found }));
  }, [form, spec.pairing, variants.data, update]);

  const setLanguage = (next: Locale) => {
    // Labels nobody wrote follow the language; what a person wrote stays.
    const resolved = spec.form === undefined ? null : resolveForm(spec.form, { locale: next });
    if (resolved?.ok) setFormState(resolved.form);
    update((current) => withKey(current, 'language', next));
  };

  // ── checks ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  const check = useMemo(() => validateSpec(spec), [spec]);
  const resolved = useStable(check.ok ? check.form : null);
  // The preview keeps the last form that held while a field is half typed (an empty label is a problem for a moment).
  const lastGood = useRef<FormDefinition | null>(null);
  if (resolved) lastGood.current = resolved;
  const previewForm = resolved ?? lastGood.current;
  // The form picker shows one layout's forms at a time; it follows the form when the form changes from elsewhere.
  const [picker, setPicker] = useState<Layout>(form?.layout ?? 'pair');
  useEffect(() => {
    if (form) setPicker(form.layout);
  }, [form?.layout]); // eslint-disable-line react-hooks/exhaustive-deps
  // What is checked and saved: a panel study with its form's estimate and reward, as the command line saves it (D-046).
  const settled = useSettled(check.ok ? { spec: withPanelTerms(spec, check.form), form: check.form } : null);
  const validation = useQuery({
    queryKey: ['study-validate', org.id, settled],
    queryFn: () => validateStudy(browserSupabase(), org.id, settled?.spec, settled?.form as FormDefinition),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
  });
  const preview = useQuery({
    queryKey: ['study-preview', org.id, settled],
    queryFn: () => previewStudy(browserSupabase(), org.id, settled?.spec, settled?.form as FormDefinition, PREVIEW_TASKS),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const dry = validation.data?.ok ? validation.data : null;
  const problems: StudyProblem[] = [...(check.ok ? [] : check.problems), ...(validation.data && !validation.data.ok && check.ok ? validation.data.problems : [])];
  const at = (key: string) => problems.filter((p) => p.at === key);
  const fieldError = (key: string) => {
    const found = problemsUnder(problems, key)[0];
    return found ? words.what(found) : undefined;
  };

  /** Under B: a second variant equal to the first. Under A: anything else wrong with the pairing. */
  const pairingError = (side: 0 | 1) => {
    const found = problemsUnder(problems, 'pairing').find((p) => (side === 1 ? p.at === 'pairing.compare.1' : p.at !== 'pairing.compare.1'));
    return found ? words.what(found) : undefined;
  };

  // The figures are behind the page while the database has not answered for what is on it. A refetch of the same
  // question is not that: its answer cannot change what is shown.
  // The database was asked about the spec with its panel or link terms added (`withPanelTerms`), so the page's spec is
  // compared the same way: compared bare, a panel or link study was always behind and could never be published.
  const stale = check.ok && (settled === null || validation.isPending || validation.isPlaceholderData || JSON.stringify(settled.spec) !== JSON.stringify(withPanelTerms(spec, check.form)));
  const tasks = dry?.tasks ?? null;
  const responsesPerTask = typeof spec.responses_per_task === 'number' ? spec.responses_per_task : 1;
  const canPublish = check.ok && dry !== null && (tasks ?? 0) > 0 && !stale;
  const dirty = saved === null || JSON.stringify(saved) !== JSON.stringify(spec);

  // ── save and publish ───────────────────────────────────────────────────────────────────────────────────────────────
  const failure = (error: unknown) => {
    const code = error instanceof DbError ? error.code : 'unavailable';
    if (code === 'invalid' || code === 'not_found' || code === 'in_use' || code === 'conflict') return t(`errors.${code}`);
    return tError(code);
  };

  const persist = async (): Promise<string> => {
    if (!check.ok) throw new DbError('invalid');
    const id = await saveStudy(browserSupabase(), org.id, { ...(studyId ? { id: studyId } : {}), spec: withPanelTerms(spec, check.form), form: check.form });
    setStudyId(id);
    setSaved(spec);
    return id;
  };

  const save = useMutation({
    mutationFn: persist,
    onSuccess: (id) => {
      toast.show({ title: t('saved'), tone: 'good' });
      void queries.invalidateQueries({ queryKey: ['studies', org.id] });
      if (!study) router.replace(orgPath(org.slug, 'studies', id));
    },
    onError: (error) => toast.show({ title: failure(error), tone: 'bad' }),
  });

  const publish = useMutation({
    mutationFn: async () => {
      const id = dirty || !studyId ? await persist() : studyId;
      const made = await publishStudy(browserSupabase(), id);
      return { id, made };
    },
    onSuccess: ({ id, made }) => {
      setPublishing(false);
      toast.show({ title: t('published', { tasks: made.tasks }), tone: 'good' });
      void queries.invalidateQueries({ queryKey: ['studies', org.id] });
      router.replace(orgPath(org.slug, 'studies', id));
      router.refresh();
    },
    onError: (error) => {
      setPublishing(false);
      toast.show({ title: failure(error), tone: 'bad' });
    },
  });

  useKey(PREVIEW_KEY, () => setFullPreview(true), previewForm !== null && !fullPreview);

  // Unsaved work is not lost to a closed tab without a question.
  useEffect(() => {
    if (!dirty || saved === null) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, saved]);

  // The form's details open by themselves when one of their fields has a problem, and close only when a person closes
  // them: a problem that goes away while someone types must not fold the field away under their cursor.
  const formProblems = problemsUnder(problems, 'form').length;
  useEffect(() => {
    if (formProblems > 0) setDetailsOpen(true);
  }, [formProblems]);

  if (datasets.length === 0) {
    return (
      <div className="flex flex-col gap-8">
        <BackLink org={org} label={t('back')} />
        <EmptyState
          title={tStudies('noData.title')}
          body={tStudies('noData.body')}
          action={
            <Link href={orgPath(org.slug, 'data', 'datasets')} className={buttonClass({ variant: 'primary' })}>
              {tStudies('noData.action')}
            </Link>
          }
        />
      </div>
    );
  }

  // ── what the page shows ───────────────────────────────────────────────────────────────────────────────────────────
  const sliceValue = typeof spec.slice === 'string' ? `slice:${spec.slice}` : object(spec.slice) && Object.keys(spec.slice).length === 0 ? 'all' : 'definition';
  const frozen = (slices.data ?? []).filter((slice) => slice.frozenAt !== null);
  const variantList = variants.data ?? [];
  const pairing = object(spec.pairing) ? (spec.pairing as Partial<{ compare: string[]; all_pairs: true; hidden_reference: string }>) : null;
  const compare = pairing?.compare ?? null;
  const tile = form ? tileOf(form.preset, form.layout) : null;
  const suggested = suggestion.data?.suggestion;
  const grouping = object(spec.grouping) ? (spec.grouping as { size?: unknown }) : null;
  // Who answers: the team, or one of the organization's panels (D-046). A panel study is a queue of independent answers.
  const audience = object(spec.audience) && (spec.audience as { kind?: unknown }).kind === 'panel' ? (spec.audience as { kind: 'panel'; panel?: string }) : null;
  // Anyone holding one of the study's public links, with or without an account; paid nothing (D-046).
  const linked = object(spec.audience) && (spec.audience as { kind?: unknown }).kind === 'link';
  const audiencePanel = audience ? (panels.find((p) => p.slug === audience.panel) ?? null) : null;

  // What the dry run and the form say a person should know before publishing.
  const warnings: string[] = [];
  if (dry) {
    const { report } = dry;
    if (dry.tasks === 0) warnings.push(t('warnings.noTasks'));
    if (form && form.layout !== 'single' && report.noCase > 0) warnings.push(t('warnings.noCase', { count: report.noCase }));
    if (report.otherVariant > 0) warnings.push(t('warnings.otherVariant', { count: report.otherVariant }));
    if (report.missingPartner > 0) warnings.push(t('warnings.missingPartner', { count: report.missingPartner }));
    if (report.ambiguous > 0) warnings.push(t('warnings.ambiguous', { count: report.ambiguous }));
    if (report.noReference > 0) warnings.push(t('warnings.noReference', { count: report.noReference }));
    if (dry.warnings.hiddenFields.length > 0) warnings.push(t('warnings.hiddenFields', { fields: dry.warnings.hiddenFields.join(', ') }));
    if (dry.warnings.unknownFields.length > 0) warnings.push(t('warnings.unknownFields', { fields: dry.warnings.unknownFields.join(', ') }));
    if (dry.warnings.blindPaths > 0) warnings.push(t('warnings.blindPaths', { count: dry.warnings.blindPaths }));
    if (dry.warnings.mixedSources.length > 0) warnings.push(t('warnings.mixedSources', { variants: dry.warnings.mixedSources.join(', ') }));
  }
  if (resolved) for (const warning of formWarnings(resolved)) warnings.push(t(`warnings.${warning}`));

  // How many problems each layer holds, so a closed layer still says so.
  const under = (keys: readonly string[]) => problems.filter((p) => keys.some((key) => p.at === key || p.at.startsWith(`${key}.`))).length;
  const layerProblems = [under(['name', 'dataset', 'slice']), under(['form', 'pairing', 'language']), under(['audience'])];
  const time = resolved && tasks !== null ? duration(studyMinutes(resolved, tasks, responsesPerTask)) : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <BackLink org={org} label={t('back')} />
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <PageTitle title={study ? (typeof saved?.name === 'string' ? saved.name : study.name) : t('titleNew')} info={t('info')} />
          {study && (
            <Link href={`${orgPath(org.slug, 'studies', 'new')}?from=${study.id}`} className={buttonClass({ variant: 'ghost' })}>
              {t('duplicate')}
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        {/* 1. Name and data */}
        <Layer
          index={0}
          title={t('layers.basics')}
          color="data-1"
          open={open[0] ?? false}
          onToggle={() => toggle(0)}
          problems={layerProblems[0] ? t('layers.problems', { count: layerProblems[0] }) : null}
          aside={dry ? t('data.counts', { items: dry.items, variants: variantList.length }) : undefined}
        >
          <Field label={t('name.label')} error={at('name')[0] ? words.what(at('name')[0] as StudyProblem) : undefined}>
            <Input
              value={typeof spec.name === 'string' ? spec.name : ''}
              maxLength={SPEC_LIMITS.nameLength}
              autoComplete="off"
              onChange={(event) => {
                setNameFollows(false);
                update((current) => withKey(current, 'name', event.target.value));
              }}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('data.dataset')} error={fieldError('dataset')}>
              <Select
                value={typeof spec.dataset === 'string' ? spec.dataset : ''}
                onChange={(event) => {
                  const slug = event.target.value;
                  suggestedFor.current = null;
                  update((current) => withKey(withKey(withKey(current, 'dataset', slug), 'slice', {}), 'pairing', undefined));
                }}
              >
                {!dataset && <option value={typeof spec.dataset === 'string' ? spec.dataset : ''}>{String(spec.dataset ?? '')}</option>}
                {datasets.map((d) => (
                  <option key={d.id} value={d.slug}>
                    {d.name} · {t('data.items', { count: d.itemCount })}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('data.slice')} hint={sliceValue === 'definition' ? t('data.definitionHint') : t('data.sliceHint')} error={fieldError('slice')}>
              <Select
                value={sliceValue}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'definition') return;
                  update((current) => withKey(current, 'slice', value === 'all' ? {} : value.slice('slice:'.length)));
                }}
              >
                <option value="all">{t('data.all')}</option>
                {sliceValue === 'definition' && <option value="definition">{t('data.definition')}</option>}
                {typeof spec.slice === 'string' && !frozen.some((s) => s.name === spec.slice) && <option value={sliceValue}>{spec.slice}</option>}
                {frozen.map((slice) => (
                  <option key={slice.id} value={`slice:${slice.name}`}>
                    {slice.name} · {t('data.items', { count: slice.itemCount ?? 0 })}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {sliceValue === 'definition' && <pre className="overflow-x-auto rounded-lg bg-fill/60 px-3 py-2 font-mono text-[0.75rem] text-muted">{JSON.stringify(spec.slice)}</pre>}
          <LayerNext onClick={() => advance(0)}>{t('layers.next')}</LayerNext>
        </Layer>

        {/* 2. Form */}
        <Layer
          index={1}
          title={t('form.title')}
          color="data-2"
          open={open[1] ?? false}
          onToggle={() => toggle(1)}
          problems={layerProblems[1] ? t('layers.problems', { count: layerProblems[1] }) : null}
          aside={form && !(open[1] ?? false) ? presetName(form.preset) : undefined}
        >
          {suggested && suggestion.data && (
            <p className="text-[0.8125rem] text-muted">
              {suggested.reason === 'shared_set'
                ? t('form.suggested.set', { variants: new Intl.ListFormat(locale, { type: 'conjunction' }).format(suggestion.data.set ?? []), cases: suggestion.data.setCases ?? 0, form: presetName(suggested.preset) })
                : suggested.reason === 'shared_cases'
                  ? t('form.suggested.shared', { a: suggestion.data.pair?.[0] ?? '', b: suggestion.data.pair?.[1] ?? '', cases: suggestion.data.sharedCases ?? 0, form: presetName(suggested.preset) })
                  : t('form.suggested.plain', { form: presetName(suggested.preset) })}
            </p>
          )}
          {/* First how many items a task shows, then that layout's forms; a dot marks the layout holding the chosen form. */}
          <div className="flex flex-col gap-3">
            <Segmented
              label={t('form.title')}
              value={picker}
              onChange={setPicker}
              className="max-w-full self-start overflow-x-auto"
              options={(['single', 'pair', 'set'] as const).map((layout) => ({
                value: layout,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    {t(`form.layouts.${layout}`)}
                    {form?.layout === layout && picker !== layout && <span aria-hidden className="size-1.5 rounded-full bg-mark" />}
                  </span>
                ),
              }))}
            />
            <Tiles
              label={t(`form.layouts.${picker}`)}
              value={tile}
              onChange={(value: TileValue) => {
                const [preset, chosenLayout] = value.split(':') as [PresetKey, Layout];
                choose(preset, chosenLayout);
              }}
              className="lg:grid-cols-2 xl:grid-cols-3"
              options={[
                ...TILES.filter((entry) => entry.layout === picker),
                // A form the editor no longer offers stays shown while it is the one chosen (a draft, a copy, the command line).
                ...(form && form.layout === picker && !isOffered(form.preset) ? [{ preset: form.preset, layout: form.layout }] : []),
              ].map((entry) => ({
                value: tileOf(entry.preset, entry.layout),
                label: presetName(entry.preset),
                hint: tStudies(`presets.${entry.preset}.hint`),
                note: suggested && suggested.preset === entry.preset && suggested.layout === entry.layout ? t('form.suggestedNote') : undefined,
              }))}
            />
          </div>

          {form?.layout === 'pair' && (
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[0.8125rem] font-medium text-ink">{t('pairing.title')}</span>
                <Segmented
                  label={t('pairing.title')}
                  value={pairing?.all_pairs ? 'all' : 'compare'}
                  onChange={(value) => {
                    const pair = compare ?? suggestedPair(variantList);
                    update((current) => withKey(current, 'pairing', value === 'all' ? { all_pairs: true } : pair ? { compare: pair } : undefined));
                  }}
                  options={[
                    { value: 'compare', label: t('pairing.compare') },
                    { value: 'all', label: t('pairing.all') },
                  ]}
                />
              </div>
              {!pairing?.all_pairs && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {([0, 1] as const).map((side) => (
                    <Field key={side} label={t(side === 0 ? 'pairing.a' : 'pairing.b')} error={pairingError(side)}>
                      <Select
                        value={compare?.[side] ?? ''}
                        onChange={(event) => {
                          const next: [string, string] = [compare?.[0] ?? '', compare?.[1] ?? ''];
                          next[side] = event.target.value;
                          update((current) => withKey(current, 'pairing', { compare: next }));
                        }}
                      >
                        {!compare?.[side] && <option value="">{t('pairing.choose')}</option>}
                        {compare?.[side] && !variantList.some((v) => v.variant === compare[side]) && <option value={compare[side]}>{compare[side]}</option>}
                        {variantList.map((v) => (
                          <option key={v.variant} value={v.variant}>
                            {v.variant} · {t('data.items', { count: v.items })}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  ))}
                </div>
              )}
              <p className="text-[0.8125rem] text-muted">{pairing?.all_pairs ? t('pairing.allHint') : t('pairing.compareHint')}</p>
            </div>
          )}
          {form?.layout === 'set' && (
            <div className="flex flex-col gap-3 border-t border-line pt-5">
              <span className="text-[0.8125rem] font-medium text-ink">{t('pairing.setTitle')}</span>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(compare ?? []).map((variant, place) => {
                  const found = problems.find((p) => p.at === `pairing.compare.${place}`);
                  return (
                    <Field key={place} label={t('pairing.place', { place: place + 1 })} error={found ? words.what(found) : undefined}>
                      <div className="flex gap-2">
                        <Select
                          className="min-w-0 flex-1"
                          value={variant}
                          onChange={(event) => setCompare((compare ?? []).map((current, index) => (index === place ? event.target.value : current)))}
                        >
                          {!variantList.some((v) => v.variant === variant) && <option value={variant}>{variant}</option>}
                          {variantList.map((v) => (
                            <option key={v.variant} value={v.variant}>
                              {v.variant} · {t('data.items', { count: v.items })}
                            </option>
                          ))}
                        </Select>
                        {(compare ?? []).length > SET_SIZES.min && (
                          <Button size="sm" variant="ghost" onClick={() => setCompare((compare ?? []).filter((_, index) => index !== place))}>
                            {t('pairing.remove')}
                          </Button>
                        )}
                      </div>
                    </Field>
                  );
                })}
              </div>
              {(() => {
                const unused = variantList.find((v) => !(compare ?? []).includes(v.variant));
                const general = problemsUnder(problems, 'pairing').find((p) => !/^pairing\.compare\.\d+$/.test(p.at) && p.at !== 'pairing.hidden_reference');
                return (
                  <>
                    {general && (
                      <p role="alert" className="text-[0.8125rem] text-bad">
                        {(compare ?? []).length === 0 && variantList.length < SET_SIZES.min ? t('pairing.setTooFew', { min: SET_SIZES.min }) : words.what(general)}
                      </p>
                    )}
                    {(compare ?? []).length > 0 && (compare ?? []).length < SET_SIZES.max && unused && (
                      <Button size="sm" className="self-start" onClick={() => setCompare([...(compare ?? []), unused.variant])}>
                        {t('pairing.add')}
                      </Button>
                    )}
                  </>
                );
              })()}
              <p className="text-[0.8125rem] text-muted">{t('pairing.setHint', { min: SET_SIZES.min, max: SET_SIZES.max })}</p>
              {/* A set whose items are each scored may hide the reference itself among them (MUSHRA). */}
              {form.questions.some((question) => question.type === 'multi_slider') && (compare ?? []).length > 0 && (
                <Field label={t('pairing.hidden')} hint={t('pairing.hiddenHint')} error={(() => {
                  const found = problems.find((p) => p.at === 'pairing.hidden_reference');
                  return found ? words.what(found) : undefined;
                })()}>
                  <Select className="sm:max-w-xs" value={pairing?.hidden_reference ?? ''} onChange={(event) => setHidden(event.target.value)}>
                    <option value="">{t('pairing.hiddenNone')}</option>
                    {(compare ?? []).map((variant) => (
                      <option key={variant} value={variant}>
                        {variant}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          )}

          {form ? (
            <>
              <p className="text-[0.8125rem] text-muted">{t('form.cost', { keys: keysPerTask(form), seconds: estimateSeconds(form) })}</p>
              {/* The questions, options and display settings: rarely changed, so folded away (D-050). */}
              <details className="group border-t border-line pt-4" open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
                <summary className="flex cursor-pointer list-none items-center gap-2 text-[0.8125rem] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <CaretDownIcon aria-hidden className="size-3.5 -rotate-90 text-muted transition-transform duration-150 group-open:rotate-0" />
                  {t('form.details')}
                </summary>
                <div className="mt-4 flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[0.8125rem] font-medium text-ink">{t('form.language')}</span>
                    <Segmented
                      label={t('form.language')}
                      value={language}
                      onChange={setLanguage}
                      options={[
                        { value: 'tr', label: t('form.languages.tr') },
                        { value: 'en', label: t('form.languages.en') },
                      ]}
                    />
                  </div>
                  <FormEditor form={form} language={language} onChange={editForm} problems={problemsUnder(problems, 'form')} fields={fields.data ?? []} />
                </div>
              </details>
            </>
          ) : (
            <p role="alert" className="text-sm text-bad">
              {t('form.unreadable')}
            </p>
          )}
          <LayerNext onClick={() => advance(1)}>{t('layers.next')}</LayerNext>
        </Layer>

        {/* 3. Who answers */}
        <Layer
          index={2}
          title={t('audience.title')}
          color="data-3"
          open={open[2] ?? false}
          onToggle={() => toggle(2)}
          problems={layerProblems[2] ? t('layers.problems', { count: layerProblems[2] }) : null}
          aside={!(open[2] ?? false) ? (audience ? t('audience.panelSummary', { name: audiencePanel?.name ?? audience.panel ?? '' }) : linked ? t('audience.link') : t('audience.internal')) : undefined}
        >
          <Tiles
            label={t('audience.title')}
            value={audience ? 'panel' : linked ? 'link' : 'internal'}
            onChange={(value) =>
              update((current) => {
                // A panel or link study is a queue: independent answers, no groups. The team is not paid, and neither
                // is a link: the estimate and reward follow on saving (`withPanelTerms`).
                const bare = withKey(withKey(current, 'estimate', undefined), 'reward', undefined);
                if (value === 'panel' && panels[0]) return withKey(withKey(withKey(bare, 'audience', { kind: 'panel', panel: panels[0].slug }), 'response_mode', undefined), 'grouping', undefined);
                if (value === 'link') return withKey(withKey(withKey(bare, 'audience', { kind: 'link' }), 'response_mode', undefined), 'grouping', undefined);
                return withKey(bare, 'audience', undefined);
              })
            }
            className="lg:grid-cols-3"
            options={[
              { value: 'internal', label: t('audience.internal'), hint: t('audience.internalHint') },
              ...(panels.length > 0 ? [{ value: 'panel' as const, label: t('audience.panel'), hint: t('audience.panelHint') }] : []),
              { value: 'link' as const, label: t('audience.link'), hint: t('audience.linkHint') },
            ]}
          />
          {panels.length === 0 && (
            <p className="text-[0.8125rem] text-muted">
              {t.rich('audience.noPanel', { link: (chunks) => <Link href={orgPath(org.slug, 'panel')} className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">{chunks}</Link> })}
            </p>
          )}
          {audience && (
            <Field label={t('audience.whichPanel')} error={fieldError('audience')}>
              <Select value={audience.panel ?? ''} onChange={(event) => update((current) => withKey(current, 'audience', { kind: 'panel', panel: event.target.value }))}>
                {panels.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {t('audience.panelOption', { name: p.name, active: p.active })}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <LayerNext onClick={() => advance(2)}>{t('layers.toSummary')}</LayerNext>
        </Layer>

        {/* Last, before publishing: the desk as a reviewer will see it, and what the choices make. */}
        <section id="study-layer-3" aria-label={t('summary.title')} className="grid scroll-mt-24 grid-cols-1 items-start gap-6 rounded-lg border border-line bg-surface px-5 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="hidden min-w-0 flex-col gap-3 lg:flex">
            <SectionTitle level={2} color="data-4">
              {t('preview.title')}
            </SectionTitle>
            <PreviewPanel
              form={previewForm}
              preview={preview.data}
              loading={preview.isPending && settled !== null}
              failed={preview.isError}
              fields={fields.data ?? []}
              connectionId={dataset?.connectionId ?? null}
              viewer={viewer}
              full={fullPreview}
              onFull={setFullPreview}
              fullKey={PREVIEW_KEY}
            />
          </div>
          <div className="flex flex-col gap-5">
            <SectionTitle level={2} color="data-5">
              {t('summary.title')}
            </SectionTitle>
            {/* The time is what a person plans by, so it is the summary's first and largest figure. */}
            <div aria-live="polite" className={cn('flex flex-col gap-1 transition-opacity duration-100', stale && 'opacity-60')}>
              <span className="text-[0.8125rem] text-muted">{t('summary.time')}</span>
              <span className="type-title font-mono text-ink tabular-nums">{time ?? t('summary.none')}</span>
              {form && <span className="text-[0.8125rem] text-muted">{t('summary.timeHint', { seconds: estimateSeconds(form) })}</span>}
            </div>
            <dl aria-live="polite" className={cn('flex flex-col gap-2.5 border-t border-line pt-4 text-sm transition-opacity duration-100', stale && 'opacity-60')}>
              <Figure label={t('summary.items')}>{dry ? format.number(dry.items) : t('summary.none')}</Figure>
              <Figure label={t('summary.tasks')}>{tasks !== null ? format.number(tasks) : t('summary.none')}</Figure>
              {grouping !== null && <Figure label={t('summary.groups')}>{dry?.groups != null ? format.number(dry.groups) : t('summary.none')}</Figure>}
              <Figure label={t('summary.audience')} text>
                {audience ? t('audience.panelSummary', { name: audiencePanel?.name ?? audience.panel ?? '' }) : linked ? t('audience.link') : t('audience.internal')}
              </Figure>
              {/* A panel study's reward is still worked out and saved with it (`withPanelTerms`), but not shown here yet
                  (the user's call, 2026-11-28): the rate is a hypothesis until the money rules are settled. */}
            </dl>

            {problems.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-[0.8125rem] font-medium text-bad">{t('summary.problems', { count: problems.length })}</h3>
                <ul className="flex flex-col gap-1.5 text-[0.8125rem]">
                  {problems.map((problem) => (
                    <li key={`${problem.code}@${problem.at}`} className="flex flex-col">
                      <span className="text-ink">{words.where(problem)}</span>
                      <span className="text-muted">{words.what(problem)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {warnings.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-[0.8125rem] font-medium text-ink">{t('summary.warnings')}</h3>
                <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[0.8125rem] text-muted marker:text-dim">
                  {warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2 border-t border-line pt-4">
              <Button variant="primary" className="flex-1" disabled={!canPublish} loading={publish.isPending} onClick={() => setPublishing(true)}>
                {t('publish.open')}
              </Button>
              <Button className="flex-1" disabled={!check.ok || (!dirty && studyId !== null)} loading={save.isPending} onClick={() => save.mutate()}>
                {studyId && !dirty ? t('savedState') : t('save')}
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* A phone has no room for the desk in the page: one button opens it full screen. */}
      <Button variant="primary" disabled={previewForm === null} onClick={() => setFullPreview(true)} className="fixed right-4 bottom-4 z-30 shadow-raised lg:hidden">
        {t('preview.open')}
      </Button>

      <Dialog
        open={publishing}
        onClose={() => setPublishing(false)}
        title={t('publish.title')}
        description={t('publish.body', { tasks: tasks ?? 0, items: dry?.items ?? 0 })}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setPublishing(false)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="primary" loading={publish.isPending} onClick={() => publish.mutate()}>
              {t('publish.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}

function BackLink({ org, label }: { org: Membership; label: string }) {
  return (
    <Link href={orgPath(org.slug, 'studies')} className="inline-flex w-fit items-center gap-1.5 rounded-sm text-sm text-muted hover:text-ink">
      <ArrowLeftIcon aria-hidden className="size-4" />
      {label}
    </Link>
  );
}

/**
 * One layer of the page (D-050): a card whose header bar opens and closes it. A closed layer keeps its fields (they are only
 * hidden) and says in its header how many problems it holds and, where it helps, what was chosen in it.
 */
function Layer({
  index,
  title,
  color,
  open,
  onToggle,
  problems,
  aside,
  children,
}: {
  index: number;
  title: string;
  color: DataColor;
  open: boolean;
  onToggle: () => void;
  problems: string | null;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const panel = `study-layer-${index}-panel`;
  return (
    <section id={`study-layer-${index}`} className="scroll-mt-24 rounded-lg border border-line bg-surface">
      {/* The whole bar is the target: the one real button stretches over it (`after`), and what the bar shows besides the title is text, so a click on it lands on the button. The ring is drawn round the bar. */}
      <div
        className={cn(
          'relative flex cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-lg px-5 py-4 transition-colors duration-100 hover:bg-wash has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ink sm:px-6',
          !open && 'rounded-b-lg',
        )}
      >
        <h2 className="min-w-0">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            onClick={onToggle}
            className="flex cursor-pointer items-center gap-3 rounded-sm text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-['']"
          >
            <CaretDownIcon aria-hidden className={cn('size-4 shrink-0 text-muted transition-transform duration-150', !open && '-rotate-90')} />
            <span className="type-heading flex items-baseline gap-[0.45em] text-ink">
              <DataSquare color={color} className="translate-y-[-0.08em]" />
              <span className="min-w-0">{title}</span>
            </span>
          </button>
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {problems && <Badge tone="bad">{problems}</Badge>}
          {typeof aside === 'string' ? <span className="text-[0.8125rem] text-muted">{aside}</span> : aside}
        </div>
      </div>
      <div id={panel} hidden={!open} className="flex flex-col gap-4 border-t border-line px-5 py-6 sm:px-6">
        {children}
      </div>
    </section>
  );
}

/** The button at a layer's foot that closes it and opens the next. */
function LayerNext({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <div className="flex justify-end border-t border-line pt-4">
      <Button onClick={onClick}>{children}</Button>
    </div>
  );
}

/** One line of the summary. Numbers are set in mono (docs/design/direction.md, "Type"); words are not. */
function Figure({ label, text = false, children }: { label: string; text?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('text-right text-ink', !text && 'font-mono tabular-nums')}>{children}</dd>
    </div>
  );
}
