/**
 * How the keyboard reaches the media on screen. The desk turns a key into an action (`keyToAction` in core); the stage
 * attaches what each media action does to the things it shows. The controller sits between, so neither has to know
 * the other.
 */
import type { GlobalAction } from '@hakemli/core';

export const MEDIA_ACTIONS = [
  'togglePlay',
  'restart',
  'mute',
  'zoom',
  'switch',
  'frameBack',
  'frameForward',
  'slower',
  'faster',
  'inputs',
  'inputPrev',
  'inputNext',
  'escape',
] as const satisfies readonly GlobalAction[];

export type MediaAction = (typeof MEDIA_ACTIONS)[number];
export type MediaHandlers = Partial<Record<MediaAction, () => void>>;

export function isMediaAction(kind: string): kind is MediaAction {
  return (MEDIA_ACTIONS as readonly string[]).includes(kind);
}

export class MediaController {
  private handlers: MediaHandlers = {};

  /** The stage says what each action does; the returned function takes it back. */
  attach(handlers: MediaHandlers): () => void {
    this.handlers = handlers;
    return () => {
      if (this.handlers === handlers) this.handlers = {};
    };
  }

  /** Runs an action. False when nothing on screen does it, so the desk may use the key for something else. */
  handle(kind: string): boolean {
    if (!isMediaAction(kind)) return false;
    const handler = this.handlers[kind];
    if (!handler) return false;
    handler();
    return true;
  }
}
