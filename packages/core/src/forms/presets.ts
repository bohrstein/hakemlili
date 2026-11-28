/**
 * The presets in code (docs/product/forms.md, "Presets"): Phase 1a's fourteen and Phase 2's `slider`, `best_of_n`,
 * `ranking`, `best_worst` and `multi_ref` (D-042, D-043). Each is a form with defaults, and the rules of what a company may change
 * in it.
 *
 * A company edits question text, options and criteria; the preset fixes the layout and the answer type of its own
 * questions. Every preset may add, after its own questions, at most one tags question (`multi`) and one comment
 * question (`text`): that is how the old Review Desk form is `binary` plus free tags plus a comment (decision D-025).
 *
 * Default labels are data in the study's language, not interface text: a company replaces them.
 */
import type { Locale } from '../locale';
import {
  ITEM_SLOTS,
  SET_SIZES,
  SLOT_KEYS,
  itemSlots,
  type BestWorstQuestion,
  type ChoiceQuestion,
  type FormDefinition,
  type FormProblem,
  type Layout,
  type MultiQuestion,
  type MultiSliderQuestion,
  type Option,
  type PresetKey,
  type Question,
  type QuestionType,
  type RankQuestion,
  type ScaleQuestion,
  type SliderQuestion,
  type TextQuestion,
} from './schema';

type Words = Record<Locale, string>;
const w = (tr: string, en: string): Words => ({ tr, en });

/** What a preset fixes. `own` are the preset's own questions: their type and how many there may be. */
export type PresetRule = {
  layouts: readonly Layout[];
  reference: boolean;
  own: { type: QuestionType; min: number; max: number };
  /** For choice questions: the exact option keys, per layout, or how many options there may be. */
  optionKeys?: Partial<Record<Layout, readonly string[]>>;
  optionCount?: { min: number; max: number };
  /** Every own choice picks between the items: its keys are slot keys (a and b, perhaps tie and both bad). */
  slotsOnly?: boolean;
  /** A set's own choice picks one of its items: its keys are the set's slots. */
  itemsOnly?: boolean;
  /** A set preset: how many items a task may show, and how many it shows when the study does not say. */
  sizes?: { min: number; max: number; default: number };
  scaleMax?: readonly (5 | 7)[];
};

type OptionSpec = { key: string; label: Words; tone?: Option['tone'] };
type QuestionSpec =
  | { type: 'choice'; key: string; label: Words; options: OptionSpec[] }
  | { type: 'multi'; key: string; label: Words; options: OptionSpec[]; allowCustom: boolean; min?: number }
  | { type: 'scale'; key: string; label: Words; max: 5 | 7; minLabel?: Words; maxLabel?: Words }
  | { type: 'slider'; key: string; label: Words; minLabel?: Words; maxLabel?: Words }
  | { type: 'multi_slider'; key: string; label: Words; minLabel?: Words; maxLabel?: Words }
  | { type: 'rank'; key: string; label: Words }
  | { type: 'best_worst'; key: string; label: Words; bestLabel: Words; worstLabel: Words }
  | { type: 'text'; key: string; label: Words };

export type PresetSpec = PresetRule & {
  key: PresetKey;
  /** The default questions, per layout when the layout changes them; a set's depend on how many items it shows. */
  questions: Partial<Record<Layout, QuestionSpec[] | ((size: number) => QuestionSpec[])>>;
};

/** A set's items as options: named by their place on screen, which is all a reviewer knows of them. */
const itemOptions = (size: number): OptionSpec[] => itemSlots(size).map((slot, index) => ({ key: slot, label: w(String(index + 1), String(index + 1)) }));

const A = { key: 'a', label: w('A', 'A') };
const B = { key: 'b', label: w('B', 'B') };
const TIE = { key: 'tie', label: w('Eşit', 'Tie'), tone: 'neutral' as const };
const BOTH_BAD = { key: 'both_bad', label: w('İkisi de kötü', 'Both bad'), tone: 'bad' as const };
const YES = { key: 'yes', label: w('Evet', 'Yes'), tone: 'good' as const };
const NO = { key: 'no', label: w('Hayır', 'No'), tone: 'bad' as const };

const CRITERIA = [
  { key: 'visual', label: w('Görsel kalite', 'Visual quality') },
  { key: 'prompt', label: w('İsteme uyum', 'Follows the prompt') },
  { key: 'natural', label: w('Doğallık', 'Naturalness') },
];

const FIVE = { minLabel: w('Çok kötü', 'Very poor'), maxLabel: w('Çok iyi', 'Very good') };

export const PRESETS: Record<PresetKey, PresetSpec> = {
  binary: {
    key: 'binary',
    layouts: ['single'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    optionCount: { min: 2, max: 2 },
    questions: {
      single: [
        {
          type: 'choice',
          key: 'verdict',
          label: w('Bu çıktı iyi mi?', 'Is this output good?'),
          options: [
            { key: 'good', label: w('İyi', 'Good'), tone: 'good' },
            { key: 'bad', label: w('Kötü', 'Bad'), tone: 'bad' },
          ],
        },
      ],
    },
  },
  classify: {
    key: 'classify',
    layouts: ['single'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    optionCount: { min: 2, max: 9 },
    questions: {
      single: [
        {
          type: 'choice',
          key: 'pick',
          label: w('Bu çıktı hangi sınıfa giriyor?', 'Which class is this output in?'),
          options: [
            { key: 'usable', label: w('Kullanılabilir', 'Usable'), tone: 'good' },
            { key: 'fix', label: w('Düzeltilmeli', 'Needs fixing'), tone: 'neutral' },
            { key: 'unusable', label: w('Kullanılamaz', 'Unusable'), tone: 'bad' },
          ],
        },
      ],
    },
  },
  tags: {
    key: 'tags',
    layouts: ['single'],
    reference: false,
    own: { type: 'multi', min: 1, max: 1 },
    questions: { single: [{ type: 'multi', key: 'tags', label: w('Neler dikkatinizi çekti?', 'What stands out?'), options: [], allowCustom: true, min: 1 }] },
  },
  rating: {
    key: 'rating',
    layouts: ['single'],
    reference: false,
    own: { type: 'scale', min: 1, max: 1 },
    scaleMax: [5, 7],
    questions: { single: [{ type: 'scale', key: 'quality', label: w('Genel kalite', 'Overall quality'), max: 5, ...FIVE }] },
  },
  rubric: {
    key: 'rubric',
    layouts: ['single'],
    reference: false,
    own: { type: 'scale', min: 1, max: 8 },
    scaleMax: [5, 7],
    questions: { single: CRITERIA.map((c) => ({ type: 'scale', ...c, max: 5, ...FIVE })) },
  },
  checklist: {
    key: 'checklist',
    layouts: ['single'],
    reference: false,
    own: { type: 'choice', min: 1, max: 8 },
    optionCount: { min: 2, max: 2 },
    questions: {
      single: [
        { type: 'choice', key: 'prompt_followed', label: w('İstem karşılanmış', 'The prompt is followed'), options: [YES, NO] },
        { type: 'choice', key: 'no_artifacts', label: w('Bozulma yok', 'No artefacts'), options: [YES, NO] },
        { type: 'choice', key: 'brand_safe', label: w('Marka için güvenli', 'Safe for the brand'), options: [YES, NO] },
      ],
    },
  },
  comment: {
    key: 'comment',
    layouts: ['single'],
    reference: false,
    own: { type: 'text', min: 1, max: 1 },
    questions: { single: [{ type: 'text', key: 'comment', label: w('Yorumunuz', 'Your comment') }] },
  },
  real_or_generated: {
    key: 'real_or_generated',
    layouts: ['single', 'pair'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    optionKeys: { single: ['real', 'generated'], pair: ['a', 'b'] },
    questions: {
      single: [
        {
          type: 'choice',
          key: 'origin',
          label: w('Bu gerçek mi, üretilmiş mi?', 'Is this real or generated?'),
          options: [
            { key: 'real', label: w('Gerçek', 'Real') },
            { key: 'generated', label: w('Üretilmiş', 'Generated') },
          ],
        },
      ],
      pair: [{ type: 'choice', key: 'origin', label: w('Hangisi gerçek?', 'Which one is real?'), options: [A, B] }],
    },
  },
  ab: {
    key: 'ab',
    layouts: ['pair'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    optionKeys: { pair: ['a', 'b'] },
    questions: { pair: [{ type: 'choice', key: 'better', label: w('Hangisi daha iyi?', 'Which one is better?'), options: [A, B] }] },
  },
  ab_tie: {
    key: 'ab_tie',
    layouts: ['pair'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    optionKeys: { pair: SLOT_KEYS },
    questions: { pair: [{ type: 'choice', key: 'better', label: w('Hangisi daha iyi?', 'Which one is better?'), options: [A, B, TIE, BOTH_BAD] }] },
  },
  ab_graded: {
    key: 'ab_graded',
    layouts: ['pair'],
    reference: false,
    own: { type: 'scale', min: 1, max: 1 },
    scaleMax: [7],
    questions: {
      pair: [
        {
          type: 'scale',
          key: 'preference',
          label: w('Hangisini tercih edersiniz?', 'Which do you prefer?'),
          max: 7,
          minLabel: w('A çok daha iyi', 'A much better'),
          maxLabel: w('B çok daha iyi', 'B much better'),
        },
      ],
    },
  },
  ab_criteria: {
    key: 'ab_criteria',
    layouts: ['pair'],
    reference: false,
    own: { type: 'choice', min: 1, max: 8 },
    slotsOnly: true,
    questions: { pair: CRITERIA.map((c) => ({ type: 'choice', ...c, options: [A, B, TIE] })) },
  },
  ref_rating: {
    key: 'ref_rating',
    layouts: ['single'],
    reference: true,
    own: { type: 'scale', min: 1, max: 1 },
    scaleMax: [5, 7],
    questions: { single: [{ type: 'scale', key: 'similarity', label: w('Referansa göre kalite', 'Quality against the reference'), max: 5, ...FIVE }] },
  },
  ref_closer: {
    key: 'ref_closer',
    layouts: ['pair'],
    reference: true,
    own: { type: 'choice', min: 1, max: 1 },
    optionKeys: { pair: ['a', 'b'] },
    questions: {
      pair: [{ type: 'choice', key: 'closer', label: w('Hangisi referansa daha yakın?', 'Which one is closer to the reference?'), options: [A, B] }],
    },
  },
  slider: {
    key: 'slider',
    layouts: ['single'],
    reference: false,
    own: { type: 'slider', min: 1, max: 1 },
    questions: {
      single: [{ type: 'slider', key: 'score', label: w('Bu çıktıya 0 ile 100 arasında kaç puan verirsiniz?', 'How would you score this output, from 0 to 100?'), ...FIVE }],
    },
  },
  best_of_n: {
    key: 'best_of_n',
    layouts: ['set'],
    reference: false,
    own: { type: 'choice', min: 1, max: 1 },
    itemsOnly: true,
    sizes: { min: SET_SIZES.min, max: SET_SIZES.max, default: 4 },
    questions: {
      set: (size) => [{ type: 'choice', key: 'best', label: w('Hangisi en iyi?', 'Which one is the best?'), options: itemOptions(size) }],
    },
  },
  ranking: {
    key: 'ranking',
    layouts: ['set'],
    reference: false,
    own: { type: 'rank', min: 1, max: 1 },
    sizes: { min: SET_SIZES.min, max: SET_SIZES.max, default: 4 },
    questions: { set: [{ type: 'rank', key: 'order', label: w('En iyiden en kötüye sıralayın', 'Rank them from best to worst') }] },
  },
  best_worst: {
    key: 'best_worst',
    layouts: ['set'],
    reference: false,
    own: { type: 'best_worst', min: 1, max: 1 },
    sizes: { min: SET_SIZES.min, max: SET_SIZES.max, default: 4 },
    questions: {
      set: [{ type: 'best_worst', key: 'ends', label: w('En iyisi ve en kötüsü hangisi?', 'Which is the best, and which the worst?'), bestLabel: w('En iyi', 'Best'), worstLabel: w('En kötü', 'Worst') }],
    },
  },
  // MUSHRA: a pinned reference, and every item scored against it. The reference may be hidden among the items as one of
  // the compared variants, which the study names (`pairing.hidden_reference`).
  multi_ref: {
    key: 'multi_ref',
    layouts: ['set'],
    reference: true,
    own: { type: 'multi_slider', min: 1, max: 1 },
    sizes: { min: SET_SIZES.min, max: SET_SIZES.max, default: 4 },
    questions: {
      set: [
        {
          type: 'multi_slider',
          key: 'scores',
          label: w('Her çıktı referansa ne kadar yakın? 0 ile 100 arasında puanlayın', 'How close is each output to the reference? Score each from 0 to 100'),
          minLabel: w('Çok farklı', 'Very different'),
          maxLabel: w('Aynı', 'The same'),
        },
      ],
    },
  },
};

/**
 * The presets the study editor offers and suggests (D-050). The rest stay in the schema: a spec written by the command
 * line or an agent, a draft and a published study that name one keep working, the editor just does not offer it.
 */
export const OFFERED_PRESETS = ['binary', 'rating', 'ab', 'ab_tie', 'ref_closer', 'best_of_n', 'ranking'] as const satisfies readonly PresetKey[];

export function isOffered(preset: PresetKey): boolean {
  return (OFFERED_PRESETS as readonly PresetKey[]).includes(preset);
}

/** The input role a reference preset pins until the company names another. */
export const DEFAULT_REFERENCE_ROLE = 'reference';

function option(spec: OptionSpec, locale: Locale): Option {
  return { key: spec.key, label: spec.label[locale], ...(spec.tone ? { tone: spec.tone } : {}) };
}

/** A default question of a preset, in a language. */
export function buildQuestion(spec: QuestionSpec, locale: Locale): Question {
  const base = { key: spec.key, label: spec.label[locale], required: true };
  switch (spec.type) {
    case 'choice':
      return { ...base, type: 'choice', options: spec.options.map((o) => option(o, locale)) } satisfies ChoiceQuestion;
    case 'multi':
      return {
        ...base,
        type: 'multi',
        options: spec.options.map((o) => option(o, locale)),
        allowCustom: spec.allowCustom,
        ...(spec.min !== undefined ? { min: spec.min } : {}),
      } satisfies MultiQuestion;
    case 'scale':
      return {
        ...base,
        type: 'scale',
        min: 1,
        max: spec.max,
        ...(spec.minLabel ? { minLabel: spec.minLabel[locale] } : {}),
        ...(spec.maxLabel ? { maxLabel: spec.maxLabel[locale] } : {}),
      } satisfies ScaleQuestion;
    case 'slider':
      return {
        ...base,
        type: 'slider',
        min: 0,
        max: 100,
        ...(spec.minLabel ? { minLabel: spec.minLabel[locale] } : {}),
        ...(spec.maxLabel ? { maxLabel: spec.maxLabel[locale] } : {}),
      } satisfies SliderQuestion;
    case 'text':
      return { ...base, type: 'text', maxLength: 2_000, multiline: true } satisfies TextQuestion;
    case 'multi_slider':
      return {
        ...base,
        type: 'multi_slider',
        min: 0,
        max: 100,
        ...(spec.minLabel ? { minLabel: spec.minLabel[locale] } : {}),
        ...(spec.maxLabel ? { maxLabel: spec.maxLabel[locale] } : {}),
      } satisfies MultiSliderQuestion;
    case 'rank':
      return { ...base, type: 'rank' } satisfies RankQuestion;
    case 'best_worst':
      return { ...base, type: 'best_worst', bestLabel: spec.bestLabel[locale], worstLabel: spec.worstLabel[locale] } satisfies BestWorstQuestion;
  }
}

/** The questions a company adds after a preset's own, at most one of each. */
export const COMPANIONS = {
  tags: { type: 'multi', key: 'tags', label: w('Etiketler', 'Tags'), options: [], allowCustom: true } satisfies QuestionSpec,
  comment: { type: 'text', key: 'comment', label: w('Yorum', 'Comment') } satisfies QuestionSpec,
};

/** A companion question, optional by default: a tag or a comment is extra, not the answer. */
export function companion(kind: keyof typeof COMPANIONS, locale: Locale): Question {
  return { ...buildQuestion(COMPANIONS[kind], locale), required: false };
}

/** A preset's default form, in a language and one of its layouts; a set's for `size` items (the preset's own number when not said). */
export function presetForm(key: PresetKey, { locale, layout, size }: { locale: Locale; layout?: Layout; size?: number }): FormDefinition {
  const preset = PRESETS[key];
  const chosen = layout ?? (preset.layouts[0] as Layout);
  const items = chosen === 'set' ? (size ?? preset.sizes?.default ?? SET_SIZES.min) : undefined;
  const source = preset.questions[chosen] ?? preset.questions[preset.layouts[0] as Layout] ?? [];
  const specs = typeof source === 'function' ? source(items ?? SET_SIZES.min) : source;
  return {
    version: 1,
    preset: key,
    layout: chosen,
    ...(items !== undefined ? { size: items } : {}),
    ...(preset.reference ? { reference: { role: DEFAULT_REFERENCE_ROLE } } : {}),
    show: { inputs: 'all', fields: [] },
    questions: specs.map((spec) => buildQuestion(spec, locale)),
    behaviour: { minViewMs: 0, autoAdvance: true, allowSkip: false },
  };
}

const COMPANION_TYPES: readonly QuestionType[] = ['multi', 'text'];

/** How many of a form's questions are the preset's own: the leading run of the preset's type. */
export function ownCount(form: Pick<FormDefinition, 'preset' | 'questions'>): number {
  const type = PRESETS[form.preset].own.type;
  let count = 0;
  while (count < form.questions.length && form.questions[count]?.type === type) count += 1;
  return count;
}

/**
 * The rules a preset adds to a well-formed form (one that `parseForm` accepted). Each problem names the field it is
 * about, as the study editor shows it.
 */
export function checkPreset(form: FormDefinition): FormProblem[] {
  const preset = PRESETS[form.preset];
  const problems: FormProblem[] = [];
  if (!preset.layouts.includes(form.layout)) problems.push({ code: 'fixed_by_preset', at: 'layout' });
  if (preset.reference && !form.reference) problems.push({ code: 'missing', at: 'reference' });
  if (form.layout === 'set' && preset.sizes && form.size !== undefined && (form.size < preset.sizes.min || form.size > preset.sizes.max)) {
    problems.push({ code: 'fixed_by_preset', at: 'size' });
  }

  const own = ownCount(form);
  if (own < preset.own.min) problems.push({ code: own === 0 ? 'fixed_by_preset' : 'too_few', at: own === 0 ? 'questions.0.type' : 'questions' });
  if (own > preset.own.max) problems.push({ code: 'too_many', at: `questions.${preset.own.max}` });

  // After the preset's own questions: companions only, a tags question and a comment question at most once each.
  const seen = new Set<QuestionType>();
  for (let index = own; index < form.questions.length; index += 1) {
    const q = form.questions[index] as Question;
    if (!COMPANION_TYPES.includes(q.type) || q.type === preset.own.type) {
      problems.push({ code: 'fixed_by_preset', at: `questions.${index}.type` });
    } else if (seen.has(q.type)) {
      problems.push({ code: 'too_many', at: `questions.${index}` });
    }
    seen.add(q.type);
  }

  form.questions.slice(0, own).forEach((q, index) => {
    if (q.type === 'choice') {
      const exact = preset.optionKeys?.[form.layout];
      const keys = q.options.map((o) => o.key);
      if (exact && (keys.length !== exact.length || exact.some((k) => !keys.includes(k)))) {
        problems.push({ code: 'fixed_by_preset', at: `questions.${index}.options` });
      }
      if (preset.slotsOnly && !keys.every((k) => (SLOT_KEYS as readonly string[]).includes(k))) {
        problems.push({ code: 'fixed_by_preset', at: `questions.${index}.options` });
      }
      if (preset.itemsOnly && !keys.every((k) => (ITEM_SLOTS as readonly string[]).includes(k))) {
        problems.push({ code: 'fixed_by_preset', at: `questions.${index}.options` });
      }
      const count = preset.optionCount;
      if (count && keys.length < count.min) problems.push({ code: 'too_few', at: `questions.${index}.options` });
      if (count && keys.length > count.max) problems.push({ code: 'too_many', at: `questions.${index}.options` });
    }
    if (q.type === 'scale' && preset.scaleMax && !preset.scaleMax.includes(q.max)) {
      problems.push({ code: 'fixed_by_preset', at: `questions.${index}.max` });
    }
  });
  return problems;
}
