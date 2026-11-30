import type { GlobalAction } from '@hakemli/core';
import type { MediaLabels } from '../media/types';

/**
 * The help lists these, each with its keys. `slide` is a slider's arrows; `rank` and `ends` a ranking's and a
 * best-worst's digits; `items` and `nextItem` a score per item's digits and Enter.
 */
export type HelpEntry = GlobalAction | 'answer' | 'toggle' | 'slide' | 'rank' | 'ends' | 'items' | 'nextItem';

/** Every word of the desk, from the app's message catalog (this package has no text of its own). */
export type DeskLabels = {
  media: MediaLabels;
  progress: (index: number, total: number) => string;
  preview: string;
  help: string;
  submit: string;
  undo: string;
  locked: string;
  /** Seconds left of the view lock, shown on each answer target in place of its key cap ("3 sn"). */
  seconds: (seconds: number) => string;
  /** Said once, politely, when the view lock ends. */
  unlocked: string;
  /** The foot bar of an item's card: what a click on it does ("Bunu seç"). */
  pick: string;
  /** The same for a screen reader, naming the item by its place ("Bunu seç: A"); never a variant. */
  pickItem: (place: string) => string;
  /** The foot bar of the chosen item's card ("Seçildi"). */
  selected: string;
  /** Under the middle square of a graded pair: the two are equal ("Eşit"). */
  equal: string;
  /** What the header says after a submission: the option's label chosen ("A seçildi"); never a variant. */
  chosen: (what: string) => string;
  /** The same for an answer that chooses no option (a score, a ranking, a comment). */
  sent: string;
  optional: string;
  missing: string;
  tagPlaceholder: string;
  textPlaceholder: string;
  removeTag: (tag: string) => string;
  /** A place in a ranking: `1.` for the first. */
  place: (place: number) => string;
  /** What the next press names, under a ranking or a best-worst ("Next: Best"). */
  nextNamed: (what: string) => string;
  /** An item named by its place, read aloud: a ranking's or a best-worst's target. */
  item: (place: number) => string;
  /** A score per item's slider, read aloud: the item's number. */
  itemScore: (place: number) => string;
  /** The buttons either side of a slider: one step down, one step up (Shift: ten). */
  decrease: string;
  increase: string;
  /** Takes back what a ranking or a best-worst has named so far. */
  startOver: string;
  /** Sends a whole ranking or best-worst, or goes on to the next question: its button, next to the Enter key cap ("Tamam"). */
  confirm: string;
  done: string;
  doneBody: string;
  keys: Record<HelpEntry, string>;
};

/** How a key is drawn on a key cap. */
export function keyCap(key: string): string {
  const named: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space', Escape: 'Esc' };
  return named[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}
