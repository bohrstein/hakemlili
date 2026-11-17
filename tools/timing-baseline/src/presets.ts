/**
 * The presets of docs/product/forms.md ("Presets"), and which old screen measures which. A test keeps this list equal
 * to the table in that document.
 */
import type { OldForm } from './exports';

export const PRESETS = [
  'binary',
  'classify',
  'tags',
  'rating',
  'rubric',
  'checklist',
  'comment',
  'real_or_generated',
  'ab',
  'ab_tie',
  'ab_graded',
  'ab_criteria',
  'ref_rating',
  'ref_closer',
  'slider',
  'best_of_n',
  'ranking',
  'best_worst',
  'multi_ref',
  'mark',
] as const;

export type Preset = (typeof PRESETS)[number];

/** The old Review Desk screens and the preset each is closest to. */
export const MEASURED_BY: Record<OldForm, { preset: Preset; screen: string; caveat: string }> = {
  review: {
    preset: 'binary',
    screen: 'Review feed: one clip, thumbs up or down, optional focus points (tags) and a note',
    caveat:
      'The screen also offered tags and a note, so the overall median is an upper bound for `binary` alone; the row "verdict only" below is the closest to it',
  },
  pick: {
    preset: 'classify',
    screen: 'UGC picks: one clip, sure, maybe or no, in groups of 100',
    caveat: 'A changed pick overwrote the first one, so a clip decided twice counts once, at its last decision',
  },
};

/** Presets the old screens touch only as a part of the review screen, not on their own. */
export const PARTLY: Partial<Record<Preset, string>> = {
  tags: 'only together with a verdict (review screen, "with focus points")',
  comment: 'only together with a verdict (review screen, "with a note")',
};
