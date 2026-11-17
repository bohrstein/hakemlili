'use client';

import { useTranslations } from 'next-intl';
import {
  picksSetItems,
  FORM_LIMITS,
  PRESETS,
  companion,
  ownCount,
  type BestWorstQuestion,
  type ChoiceQuestion,
  type Locale,
  type FormDefinition,
  type MultiQuestion,
  type MultiSliderQuestion,
  type Option,
  type Question,
  type ScaleQuestion,
  type SliderQuestion,
  type StudyProblem,
} from '@hakemli/core';
import type { DatasetField } from '@hakemli/db';
import { Button, Field, Input, Select, cn } from '@hakemli/ui';
import { useProblemWords } from './words';

/** The first `prefix_n` not taken: a key for an added option or criterion. Keys are data; the label is what people read. */
function freeKey(taken: readonly string[], prefix: string): string {
  let n = taken.length + 1;
  while (taken.includes(`${prefix}_${n}`)) n += 1;
  return `${prefix}_${n}`;
}

/**
 * The questions of a form (docs/product/forms.md): what a company may change in its preset and nothing else. Text,
 * options where the preset leaves their number open, criteria in a preset that has them, the two companion questions,
 * and what the desk shows beside the items. Every change hands back a whole form; problems arrive from core by key
 * (`form.questions.1.options.0.label`) and are shown at the field.
 */
export function FormEditor({
  form,
  language,
  onChange,
  problems,
  fields,
}: {
  form: FormDefinition;
  /** The study's language: an added companion question takes its default text in it. */
  language: Locale;
  onChange: (form: FormDefinition) => void;
  problems: StudyProblem[];
  fields: readonly DatasetField[];
}) {
  const t = useTranslations('studies.editor.questions');
  const words = useProblemWords();
  const preset = PRESETS[form.preset];
  const own = ownCount(form);

  const errorAt = (at: string) => {
    const found = problems.find((p) => p.at === `form.${at}`);
    return found ? words.what(found) : undefined;
  };
  const errorUnder = (at: string) => {
    const found = problems.find((p) => p.at === `form.${at}` || p.at.startsWith(`form.${at}.`));
    return found ? words.what(found) : undefined;
  };

  const setQuestion = (index: number, question: Question) => onChange({ ...form, questions: form.questions.map((q, i) => (i === index ? question : q)) });
  const removeQuestion = (index: number) => onChange({ ...form, questions: form.questions.filter((_, i) => i !== index) });

  const criteria = preset.own.max > 1;
  const canAddCriterion = criteria && own < Math.min(preset.own.max, FORM_LIMITS.questions) && form.questions.length < FORM_LIMITS.questions;
  const addCriterion = () => {
    const last = form.questions[own - 1] as Question;
    const key = freeKey(form.questions.map((q) => q.key), 'criterion');
    const next = [...form.questions];
    next.splice(own, 0, { ...last, key, label: t('newCriterion', { number: own + 1 }) });
    onChange({ ...form, questions: next });
  };

  const hasTags = form.questions.slice(own).some((q) => q.type === 'multi');
  const hasComment = form.questions.slice(own).some((q) => q.type === 'text');
  const addCompanion = (kind: 'tags' | 'comment') => {
    const added = companion(kind, language);
    const taken = form.questions.map((q) => q.key);
    const question = taken.includes(added.key) ? { ...added, key: freeKey(taken, added.key) } : added;
    // Tags before the comment, as the old Review Desk had them.
    const next = kind === 'tags' && hasComment ? [...form.questions.slice(0, -1), question, form.questions.at(-1) as Question] : [...form.questions, question];
    onChange({ ...form, questions: next });
  };

  const shownFields = form.show.fields;
  const toggleField = (key: string) =>
    onChange({ ...form, show: { ...form.show, fields: shownFields.includes(key) ? shownFields.filter((k) => k !== key) : [...shownFields, key] } });

  return (
    <div className="flex flex-col gap-4">
      {form.questions.map((question, index) => {
        const isOwn = index < own;
        const removable = isOwn ? criteria && own > preset.own.min : true;
        return (
          <fieldset key={`${index}-${question.type}`} className="flex flex-col gap-4 rounded-lg border border-line p-4">
            <legend className="sr-only">{t('number', { number: index + 1 })}</legend>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[0.8125rem] font-medium text-ink">
                {t('number', { number: index + 1 })}
                <span className="font-normal text-muted">{isOwn ? t(`types.${question.type}`) : question.type === 'multi' ? t('companions.tags') : t('companions.comment')}</span>
                <span className="font-mono text-[0.75rem] font-normal text-dim">{question.key}</span>
              </span>
              {removable && (
                <Button variant="ghost" size="sm" onClick={() => removeQuestion(index)}>
                  {t('remove')}
                </Button>
              )}
            </div>
            <Field label={t('label')} error={errorAt(`questions.${index}.label`) ?? errorAt(`questions.${index}`)}>
              <Input value={question.label} maxLength={FORM_LIMITS.labelLength} onChange={(event) => setQuestion(index, { ...question, label: event.target.value })} />
            </Field>

            {/* A set's pick has no options to edit: they are the task's items, picked by their numbers. */}
            {question.type === 'choice' && form.layout === 'set' && picksSetItems(question) && (
              <p className="text-[0.8125rem] text-muted">{t('itemsNote', { count: question.options.length })}</p>
            )}
            {question.type === 'choice' && !(form.layout === 'set' && picksSetItems(question)) && (
              <Options
                question={question}
                fixed={Boolean(preset.optionKeys?.[form.layout]) || Boolean(preset.slotsOnly)}
                count={isOwn ? (preset.optionCount ?? { min: 2, max: FORM_LIMITS.choiceOptions }) : { min: 2, max: FORM_LIMITS.choiceOptions }}
                prefix="option"
                error={(at) => errorAt(`questions.${index}.${at}`)}
                listError={errorAt(`questions.${index}.options`)}
                onChange={(options) => setQuestion(index, { ...question, options })}
              />
            )}

            {question.type === 'multi' && (
              <>
                <Options
                  question={question}
                  fixed={false}
                  count={{ min: question.allowCustom ? 0 : 1, max: FORM_LIMITS.multiOptions }}
                  prefix="tag"
                  error={(at) => errorAt(`questions.${index}.${at}`)}
                  listError={errorAt(`questions.${index}.options`)}
                  onChange={(options) => setQuestion(index, { ...question, options } satisfies MultiQuestion)}
                />
                <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
                  <input type="checkbox" checked={question.allowCustom} onChange={(event) => setQuestion(index, { ...question, allowCustom: event.target.checked })} className="size-4 accent-[var(--hk-ink)]" />
                  {t('allowCustom')}
                </label>
              </>
            )}

            {question.type === 'scale' && <ScaleFields question={question} maxes={isOwn ? (preset.scaleMax ?? [5, 7]) : [5, 7]} error={(at) => errorAt(`questions.${index}.${at}`)} onChange={(next) => setQuestion(index, next)} />}
            {question.type === 'slider' && <SliderFields question={question} error={(at) => errorAt(`questions.${index}.${at}`)} onChange={(next) => setQuestion(index, next)} />}
            {question.type === 'multi_slider' && (
              <>
                <p className="text-[0.8125rem] text-muted">{t('scoresNote')}</p>
                <SliderFields question={question} error={(at) => errorAt(`questions.${index}.${at}`)} onChange={(next) => setQuestion(index, next)} />
              </>
            )}
            {/* A ranking and a best-worst have no options either: the reviewer names the task's items by their numbers. */}
            {question.type === 'rank' && <p className="text-[0.8125rem] text-muted">{t('rankNote')}</p>}
            {question.type === 'best_worst' && <EndsFields question={question} error={(at) => errorAt(`questions.${index}.${at}`)} onChange={(next) => setQuestion(index, next)} />}

            {!isOwn && (
              <label className="flex items-center gap-2 text-[0.8125rem] text-ink">
                <input type="checkbox" checked={question.required} onChange={(event) => setQuestion(index, { ...question, required: event.target.checked })} className="size-4 accent-[var(--hk-ink)]" />
                {t('required')}
              </label>
            )}
          </fieldset>
        );
      })}

      <div className="flex flex-wrap gap-2">
        {canAddCriterion && (
          <Button size="sm" onClick={addCriterion}>
            {t('addCriterion')}
          </Button>
        )}
        {!hasTags && form.questions.length < FORM_LIMITS.questions && preset.own.type !== 'multi' && (
          <Button size="sm" onClick={() => addCompanion('tags')}>
            {t('addTags')}
          </Button>
        )}
        {!hasComment && form.questions.length < FORM_LIMITS.questions && preset.own.type !== 'text' && (
          <Button size="sm" onClick={() => addCompanion('comment')}>
            {t('addComment')}
          </Button>
        )}
      </div>

      {form.reference && (
        <Field label={t('reference')} hint={t('referenceHint')} error={errorUnder('reference')}>
          <Input value={form.reference.role} spellCheck={false} autoComplete="off" className="font-mono" onChange={(event) => onChange({ ...form, reference: { role: event.target.value } })} />
        </Field>
      )}

      {fields.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[0.8125rem] font-medium text-ink">{t('fields')}</span>
          <span className="text-[0.8125rem] text-muted">{t('fieldsHint')}</span>
          <div role="group" aria-label={t('fields')} className="flex flex-wrap gap-1.5">
            {fields.map((field) => {
              const on = shownFields.includes(field.key);
              return (
                <button
                  key={field.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleField(field.key)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[0.8125rem] transition-colors duration-100',
                    on ? 'border-mark bg-mark text-on-mark' : 'border-line-strong text-ink hover:bg-fill',
                  )}
                >
                  {field.label ?? field.key}
                  {field.visibility === 'hidden' && <span className={cn('text-[0.75rem]', on ? 'text-on-mark' : 'text-muted')}>{t('hidden')}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('minView')} hint={t('minViewHint')} error={errorUnder('behaviour')}>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={FORM_LIMITS.minViewMs / 1000}
            value={String(form.behaviour.minViewMs / 1000)}
            onChange={(event) => onChange({ ...form, behaviour: { ...form.behaviour, minViewMs: Math.round(Number(event.target.value || 0) * 1000) } })}
          />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2.5 text-[0.8125rem] text-ink">
          <input type="checkbox" checked={form.behaviour.autoAdvance} onChange={(event) => onChange({ ...form, behaviour: { ...form.behaviour, autoAdvance: event.target.checked } })} className="size-4 accent-[var(--hk-ink)]" />
          {t('autoAdvance')}
        </label>
      </div>
    </div>
  );
}

function Options({
  question,
  fixed,
  count,
  prefix,
  error,
  listError,
  onChange,
}: {
  question: ChoiceQuestion | MultiQuestion;
  /** The preset fixes which options exist (a and b, tie, both bad): only their text changes. */
  fixed: boolean;
  count: { min: number; max: number };
  prefix: string;
  error: (at: string) => string | undefined;
  listError: string | undefined;
  onChange: (options: Option[]) => void;
}) {
  const t = useTranslations('studies.editor.questions');
  const options = question.options;
  const set = (index: number, option: Option) => onChange(options.map((o, i) => (i === index ? option : o)));
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[0.8125rem] font-medium text-ink">{t('options')}</span>
      <ol className="flex flex-col gap-2">
        {options.map((option, index) => {
          const problem = error(`options.${index}.label`) ?? error(`options.${index}`);
          return (
            <li key={`${index}-${option.key}`} className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-right font-mono text-[0.75rem] text-muted tabular-nums">{question.type === 'choice' ? index + 1 : ''}</span>
                <Input
                  aria-label={t('optionLabel', { number: index + 1 })}
                  aria-invalid={problem ? true : undefined}
                  value={option.label}
                  maxLength={FORM_LIMITS.optionLabelLength}
                  onChange={(event) => set(index, { ...option, label: event.target.value })}
                  className="h-9"
                />
                <span className="hidden w-24 shrink-0 truncate font-mono text-[0.75rem] text-dim sm:inline">{option.key}</span>
                {!fixed && options.length > count.min && (
                  <Button variant="ghost" size="sm" onClick={() => onChange(options.filter((_, i) => i !== index))}>
                    {t('remove')}
                  </Button>
                )}
              </div>
              {problem && (
                <p role="alert" className="pl-8 text-[0.8125rem] text-bad">
                  {problem}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      {listError && (
        <p role="alert" className="text-[0.8125rem] text-bad">
          {listError}
        </p>
      )}
      {!fixed && options.length < count.max && (
        <Button
          size="sm"
          className="self-start"
          onClick={() => onChange([...options, { key: freeKey(options.map((o) => o.key), prefix), label: t('newOption', { number: options.length + 1 }) }])}
        >
          {t('addOption')}
        </Button>
      )}
    </div>
  );
}

function ScaleFields({ question, maxes, error, onChange }: { question: ScaleQuestion; maxes: readonly (5 | 7)[]; error: (at: string) => string | undefined; onChange: (question: ScaleQuestion) => void }) {
  const t = useTranslations('studies.editor.questions');
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Field label={t('scaleMax')}>
        <Select value={String(question.max)} disabled={maxes.length < 2} onChange={(event) => onChange({ ...question, max: Number(event.target.value) as 5 | 7 })}>
          {maxes.map((max) => (
            <option key={max} value={max}>
              {t('scaleRange', { max })}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('minLabel')} error={error('minLabel')}>
        <Input value={question.minLabel ?? ''} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, minLabel: event.target.value || undefined })} />
      </Field>
      <Field label={t('maxLabel')} error={error('maxLabel')}>
        <Input value={question.maxLabel ?? ''} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, maxLabel: event.target.value || undefined })} />
      </Field>
    </div>
  );
}

/** A slider always runs from 0 to 100; a company only names its ends. */
/** A best-worst's two ends, as the reviewer reads them on the item they named. */
function EndsFields({ question, error, onChange }: { question: BestWorstQuestion; error: (at: string) => string | undefined; onChange: (question: BestWorstQuestion) => void }) {
  const t = useTranslations('studies.editor.questions');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[0.8125rem] text-muted">{t('endsNote')}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('bestLabel')} error={error('bestLabel')}>
          <Input value={question.bestLabel} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, bestLabel: event.target.value })} />
        </Field>
        <Field label={t('worstLabel')} error={error('worstLabel')}>
          <Input value={question.worstLabel} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, worstLabel: event.target.value })} />
        </Field>
      </div>
    </div>
  );
}

/** A slider's ends and their names; a score per item's are the same for every item. */
function SliderFields<Q extends SliderQuestion | MultiSliderQuestion>({ question, error, onChange }: { question: Q; error: (at: string) => string | undefined; onChange: (question: Q) => void }) {
  const t = useTranslations('studies.editor.questions');
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <p className="flex items-end pb-2.5 font-mono text-sm text-muted tabular-nums">{t('sliderRange', { min: question.min, max: question.max })}</p>
      <Field label={t('minLabel')} error={error('minLabel')}>
        <Input value={question.minLabel ?? ''} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, minLabel: event.target.value || undefined })} />
      </Field>
      <Field label={t('maxLabel')} error={error('maxLabel')}>
        <Input value={question.maxLabel ?? ''} maxLength={FORM_LIMITS.optionLabelLength} onChange={(event) => onChange({ ...question, maxLabel: event.target.value || undefined })} />
      </Field>
    </div>
  );
}

