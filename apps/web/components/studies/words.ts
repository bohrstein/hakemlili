'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { PRESET_KEYS, type PresetKey, type StudyProblem } from '@hakemli/core';

const isPreset = (key: string): key is PresetKey => (PRESET_KEYS as readonly string[]).includes(key);

/** A preset's name in the interface's language. An unknown key (a later phase's) is shown as it is. */
export function usePresetName(): (key: string) => string {
  const t = useTranslations('studies.presets');
  return useCallback((key: string) => (isPreset(key) ? t(`${key}.name`) : key), [t]);
}

/** Reviewer time as hours and minutes ("9 sa 43 dk"). */
export function useDuration(): (minutes: number) => string {
  const t = useTranslations('studies.duration');
  return useCallback((minutes: number) => (minutes < 60 ? t('minutes', { minutes }) : t('hours', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })), [t]);
}

const PLACES = ['name', 'language', 'dataset', 'slice', 'form', 'pairing', 'audience', 'responses_per_task', 'response_mode', 'grouping', 'seed'] as const;
type Place = (typeof PLACES)[number];

/**
 * A problem of the spec in words: what is wrong (its code) and where (its key, as the editor names that part). The
 * same sentence serves under a field and in the summary's list.
 */
export function useProblemWords(): { what: (problem: StudyProblem) => string; where: (problem: StudyProblem) => string } {
  const t = useTranslations('studies.problems');
  const what = useCallback((problem: StudyProblem) => t(`codes.${problem.code}`), [t]);
  const where = useCallback(
    (problem: StudyProblem) => {
      const [first, second, third] = problem.at.split('.');
      if (first === 'form' && second === 'questions' && third !== undefined && /^\d+$/.test(third)) return t('places.question', { number: Number(third) + 1 });
      return PLACES.includes(first as Place) ? t(`places.${first as Place}`) : problem.at;
    },
    [t],
  );
  return { what, where };
}
