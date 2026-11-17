/**
 * A task as the desk component shows it, made from a task as the database sends it to the desk (`desk_queue`, and
 * `console_study_preview` for the console's preview): its slots' first parts, the inputs, the pinned reference and the
 * fields the form names. The database already leaves out variants, cases and hidden fields; a hidden field is left out
 * here once more should one ever arrive (AGENTS.md, rule 5). Media goes through the media route, never through the
 * image optimiser.
 */
import { ITEM_SLOTS, mediaPath, type FormDefinition, type ItemSlot } from '@hakemli/core';
import type { DeskPart, DeskQueueTask } from '@hakemli/db';
import type { DeskResume, DeskTask, ViewPart } from '@hakemli/forms';

/** What both the desk's queue and the console's preview send of a task. */
export type ShownTask = { items: { slot: ItemSlot; parts: DeskPart[]; fields: Record<string, unknown> }[]; inputs: DeskPart[]; reference: DeskPart | null };

export type ShowOptions = {
  id: string;
  form: FormDefinition;
  /** The label a field is shown with. */
  labelOf: (key: string) => string;
  hidden?: ReadonlySet<string>;
  /** The media route's address of a stored file, in the connection `source` (D-040). */
  src: Src;
  flipped?: boolean;
  /** A set's slots in the order shown to this reviewer. */
  presented?: string;
};

export type Src = (key: string, source?: string) => string;

const fileName = (key: string) => key.slice(key.lastIndexOf('/') + 1);

export function viewPart(part: DeskPart, src: Src): ViewPart | null {
  const role = part.role ? { role: part.role } : {};
  const format = part.format ? { format: part.format } : {};
  if (part.key) return { modality: part.modality, name: part.role ?? fileName(part.key), src: src(part.key, part.source), ...role, ...(part.modality === 'text' ? format : {}) };
  if (part.text !== undefined) return { modality: 'text', name: part.role ?? part.modality, text: part.text, ...role, ...format };
  return null;
}

function shownValue(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map((entry) => (typeof entry === 'object' && entry !== null ? JSON.stringify(entry) : String(entry))).join(', ');
  return null;
}

const samePart = (a: DeskPart, b: DeskPart) => a.role === b.role && a.key === b.key && a.source === b.source && a.text === b.text;

/** One task for the desk, or null when it has nothing to judge (no part in a slot the form needs). */
export function deskTask(task: ShownTask, { id, form, labelOf, hidden = new Set(), src, flipped, presented }: ShowOptions): DeskTask | null {
  const slotA = task.items.find((item) => item.slot === 'a');
  const slotB = task.items.find((item) => item.slot === 'b');
  const first = (slot: typeof slotA) => (slot?.parts[0] ? viewPart(slot.parts[0], src) : null);
  const a = first(slotA);
  const b = first(slotB);
  if (!slotA || !a || (form.layout === 'pair' && !b)) return null;
  // A set shows every one of its items: one that has nothing to show leaves nothing to judge.
  const set = form.layout === 'set' ? ITEM_SLOTS.slice(0, form.size ?? 0).map((slot) => [slot, first(task.items.find((item) => item.slot === slot))] as const) : [];
  if (form.layout === 'set' && (set.length < 3 || set.some(([, part]) => !part))) return null;

  const reference = task.reference ? viewPart(task.reference, src) : null;
  // The reference is pinned beside the items, so it is not listed again among the inputs.
  const inputs = task.inputs.filter((part) => !(task.reference && samePart(part, task.reference))).flatMap((part) => viewPart(part, src) ?? []);
  const values = form.show.fields.flatMap((key) => {
    const value = hidden.has(key) ? null : shownValue(slotA.fields[key]);
    return value === null ? [] : [{ label: labelOf(key), value }];
  });
  return {
    id,
    items: form.layout === 'set' ? (Object.fromEntries(set) as DeskTask['items']) : form.layout === 'pair' && b ? { a, b } : { a },
    inputs,
    ...(reference ? { reference } : {}),
    ...(values.length > 0 ? { fields: values } : {}),
    ...(form.layout === 'pair' ? { flipped: Boolean(flipped) } : {}),
    ...(form.layout === 'set' && presented ? { presented } : {}),
  };
}

export type QueueContext = { form: FormDefinition; fields: readonly { key: string; label: string }[] };

/**
 * The desk's tasks from the queue the database sent, and where the desk takes them up: the answers already given (the
 * reviewer's own in independent mode, the live decisions in shared mode) and which of them the reviewer may take back.
 * The side order is the one the database chose for this reviewer. A field the dataset does not mark shown never comes,
 * so only shown ones have labels.
 */
export function queueTasks(queue: readonly DeskQueueTask[], { form, fields }: QueueContext): { tasks: DeskTask[]; initial: DeskResume } {
  const labels = new Map(fields.map((field) => [field.key, field.label]));
  const shown = new Set(labels.keys());
  const hidden = new Set(form.show.fields.filter((key) => !shown.has(key)));
  const tasks: DeskTask[] = [];
  const initial: DeskResume = { answers: {}, submitted: [] };
  for (const task of queue) {
    const desk = deskTask(task, {
      id: task.task,
      form,
      labelOf: (key) => labels.get(key) ?? key,
      hidden,
      src: (key, source) => mediaPath({ kind: 'task', id: task.task }, key, source),
      flipped: task.presented === 'ba',
      presented: task.presented,
    });
    if (!desk) continue;
    const index = tasks.length;
    tasks.push(desk);
    if (task.answers) {
      initial.answers[index] = task.answers;
      if (task.decidedByMe !== false) initial.submitted.push(index);
    }
  }
  return { tasks, initial };
}
