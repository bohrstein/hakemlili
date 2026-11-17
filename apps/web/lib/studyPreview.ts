/**
 * The desk tasks "preview as reviewer" shows, made from the first tasks a study spec would make on the company's own
 * items (`previewStudy`). The company sees what a reviewer would see (docs/product/surfaces.md, "Preview"): the database
 * already sends a task as the desk receives it (no variant, no case, only the fields the dataset marks shown), and this
 * leaves out a hidden field once more should one ever arrive (AGENTS.md, rule 5). Media goes through the media route
 * under the connection each file is in, never through the image optimiser.
 */
import { fnv1a, itemSlots, mediaPath, type FormDefinition } from '@hakemli/core';
import type { DatasetField, PreviewTask } from '@hakemli/db';
import type { DeskTask } from '@hakemli/forms';
import { deskTask } from './deskTasks';

export type PreviewContext = {
  form: FormDefinition;
  /** The dataset's fields: their labels, and which are hidden. */
  fields: readonly Pick<DatasetField, 'key' | 'label' | 'visibility'>[];
  connectionId: string;
  /** Who is looking: a pair's side order is a hash of it and the task, as a reviewer's would be (forms.md, rule 8). */
  viewer: string;
};

/** A set's slots in a fixed shuffled order for one viewer and task. */
export function previewOrder(viewer: string, id: string, size: number): string {
  return itemSlots(size)
    .map((slot) => ({ slot, rank: fnv1a(`${viewer}:${id}:${slot}`) }))
    .sort((a, b) => a.rank - b.rank || (a.slot < b.slot ? -1 : 1))
    .map((entry) => entry.slot)
    .join('');
}

export function previewTasks(tasks: readonly PreviewTask[], { form, fields, connectionId, viewer }: PreviewContext): DeskTask[] {
  const hidden = new Set(fields.filter((field) => field.visibility === 'hidden').map((field) => field.key));
  const labelOf = new Map(fields.map((field) => [field.key, field.label ?? field.key]));
  return tasks.flatMap((task) => {
    const id = `preview-${task.seq}`;
    const desk = deskTask(task, {
      id,
      form,
      labelOf: (key) => labelOf.get(key) ?? key,
      hidden,
      // Each file under the connection it is in; the dataset's own when a part names none.
      src: (key, source) => mediaPath({ kind: 'connection', id: source ?? connectionId }, key),
      flipped: fnv1a(`${viewer}:${id}`) % 2 === 1,
      // A set's order, drawn from the viewer and the task as a reviewer's is drawn by the database: the same on every look.
      ...(form.layout === 'set' ? { presented: previewOrder(viewer, id, form.size ?? 0) } : {}),
    });
    return desk ? [desk] : [];
  });
}
