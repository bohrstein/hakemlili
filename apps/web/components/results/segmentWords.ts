'use client';

import { useTranslations } from 'next-intl';
import { provinceName, segmentOf, type InsightDimension, type InsightScalar } from '@hakemli/core';

/**
 * The words for a segment's values (D-046): a gender, an education or an occupation by its catalog's word, a province by
 * its name, the kind of participant by ours; an age range is already words. Null for any other dimension.
 */
export function useSegmentWords(): (dimension: InsightDimension | string, value: InsightScalar | undefined) => string | null {
  const reviewer = useTranslations('reviewer');
  const t = useTranslations('results');
  // Paths built from codes the database checked; an unknown code shows as itself.
  const fromReviewer = (path: string, code: string) => {
    const key = path as Parameters<typeof reviewer>[0];
    return reviewer.has(key) ? reviewer(key) : code;
  };
  return (dimension, value) => {
    const key = segmentOf(dimension);
    if (key === null || value === null || value === undefined) return null;
    const code = String(value);
    switch (key) {
      case 'gender':
        return fromReviewer(`genders.${code}`, code);
      case 'education':
        return fromReviewer(`education.${code}`, code);
      case 'occupation':
        return fromReviewer(`occupations.${code}`, code);
      case 'city':
        return provinceName(code) ?? code;
      case 'participant': {
        const path = `participants.${code}` as Parameters<typeof t>[0];
        return t.has(path) ? t(path) : code;
      }
      default:
        return code;
    }
  };
}
