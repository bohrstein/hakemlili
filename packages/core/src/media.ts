/**
 * How a stored file is shown, from its name alone. The name is a hint, not a promise: the connection check reports a
 * bucket that serves files with the wrong type (docs/architecture/bucket-access.md, "Connection check").
 */
export type MediaKind = 'image' | 'video' | 'audio' | 'text' | 'other';

const BY_EXTENSION: Record<string, MediaKind> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  gif: 'image',
  avif: 'image',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  m4v: 'video',
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  ogg: 'audio',
  flac: 'audio',
  txt: 'text',
  json: 'text',
  md: 'text',
};

export function mediaKind(key: string): MediaKind {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'other';
  return BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? 'other';
}

/**
 * Whose permission a media request is asked under. A member reads keys of their organization's connection; a reviewer
 * reads the parts the desk shows of a task issued to them (`desk_media_grant`). Written `connection:<id>` or
 * `task:<id>` in a URL.
 */
export type MediaContext = { kind: 'connection' | 'task'; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function parseMediaContext(value: string | null | undefined): MediaContext | null {
  if (typeof value !== 'string') return null;
  const match = /^(connection|task):(.+)$/.exec(value);
  const id = match?.[2]?.toLowerCase();
  return match && id && UUID.test(id) ? { kind: match[1] as MediaContext['kind'], id } : null;
}

export function mediaContextParam(context: MediaContext): string {
  return `${context.kind}:${context.id}`;
}

/**
 * The address of one file through the media route, which checks permission and redirects to a short-lived link. On the
 * desk, `source` names the connection the file is in: two files of one task may share a key in two buckets (D-040).
 */
export function mediaPath(context: MediaContext, key: string, source?: string | null): string {
  return `/api/media?${new URLSearchParams({ ctx: mediaContextParam(context), key, ...(source ? { source } : {}) }).toString()}`;
}

/** A `source` from a URL: a connection id, or null. */
export function parseMediaSource(value: string | null | undefined): string | null {
  const id = typeof value === 'string' ? value.toLowerCase() : '';
  return UUID.test(id) ? id : null;
}
