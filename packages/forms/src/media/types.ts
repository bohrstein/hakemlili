import type { ItemSlot, Modality, TextFormat } from '@hakemli/core';

/** One part as the desk shows it: a file through a link the app made, or inline text. */
export type ViewPart = {
  modality: Modality;
  /** What the part is called: its file name, or its input role. */
  name: string;
  /** Where the browser reads the file (the app's media route); absent for inline text. */
  src?: string;
  text?: string;
  format?: TextFormat;
  /** The input role, for an input part. */
  role?: string;
};

/** A place on the stage, by the letter of its turn: `a` first (the left of a pair), then `b`, and on through a set. */
export type Side = ItemSlot;

/** The items of one task by place: one, a pair, or a set of up to eight. */
export type StageItems = { a: ViewPart } & Partial<Record<ItemSlot, ViewPart>>;

/** Every word the viewers show or read aloud, from the app's message catalog: this package has no text of its own. */
export type MediaLabels = {
  a: string;
  b: string;
  reference: string;
  inputs: string;
  loading: string;
  textFailed: string;
  mediaFailed: string;
  noWaveform: string;
  open: string;
  play: string;
  pause: string;
  close: string;
  previous: string;
  next: string;
  /** Marks the side whose sound is heard in a pair. */
  audible: string;
  /** Read aloud for a word only one side of a text pair has. */
  onlyHere: string;
  position: (index: number, total: number) => string;
};
