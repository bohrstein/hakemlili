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
  /** Takes back what a ranking or a best-worst has named so far. */
  startOver: string;
  done: string;
  doneBody: string;
  keys: Record<HelpEntry, string>;
};

/** How a key is drawn on a key cap. */
export function keyCap(key: string): string {
  const named: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space', Escape: 'Esc' };
  return named[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}
