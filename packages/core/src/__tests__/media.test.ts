import { describe, expect, it } from 'vitest';
import { mediaContextParam, mediaKind, mediaPath, parseMediaContext, parseMediaSource } from '../media';

const ID = '11111111-1111-4111-8111-111111111111';

describe('mediaKind', () => {
  it.each([
    ['exports/a.png', 'image'],
    ['exports/a.JPG', 'image'],
    ['exports/clip.mp4', 'video'],
    ['exports/clip.webm', 'video'],
    ['exports/voice.wav', 'audio'],
    ['exports/caption.txt', 'text'],
    ['exports/meta.json', 'text'],
    ['exports/archive.zip', 'other'],
    ['exports/no-extension', 'other'],
    ['exports/.hidden', 'other'],
    ['exports.d/file', 'other'],
  ] as const)('shows %s as %s', (key, kind) => {
    expect(mediaKind(key)).toBe(kind);
  });
});

describe('media context', () => {
  it('reads a connection context and writes it back the same', () => {
    const context = parseMediaContext(`connection:${ID}`);
    expect(context).toEqual({ kind: 'connection', id: ID });
    expect(context && mediaContextParam(context)).toBe(`connection:${ID}`);
  });

  it('reads a task context, for the desk', () => {
    const context = parseMediaContext(`task:${ID}`);
    expect(context).toEqual({ kind: 'task', id: ID });
    expect(context && mediaContextParam(context)).toBe(`task:${ID}`);
    expect(mediaPath({ kind: 'task', id: ID }, 'exports/a.png')).toBe(`/api/media?ctx=task%3A${ID}&key=exports%2Fa.png`);
  });

  it('reads an id in either case as one id', () => {
    expect(parseMediaContext(`connection:${ID.toUpperCase()}`)).toEqual({ kind: 'connection', id: ID });
  });

  it('refuses anything else', () => {
    for (const value of [null, undefined, '', ID, `study:${ID}`, 'connection:', 'task:not-a-uuid', 'connection:not-a-uuid', `connection:${ID}x`, `task:${ID};drop`]) {
      expect(parseMediaContext(value)).toBeNull();
    }
  });

  it('builds the address of a file through the media route, with the key escaped', () => {
    expect(mediaPath({ kind: 'connection', id: ID }, 'exports/a b&c.png')).toBe(`/api/media?ctx=connection%3A${ID}&key=exports%2Fa+b%26c.png`);
  });
});

describe('the file\'s source', () => {
  it('names the connection a desk file is in, and reads only a connection id back', () => {
    const SOURCE = '9c3a2b10-0000-4000-8000-000000000002';
    expect(mediaPath({ kind: 'task', id: '7f3c2a10-0000-4000-8000-000000000001' }, 'out/1.mp4', SOURCE)).toBe(`/api/media?ctx=task%3A7f3c2a10-0000-4000-8000-000000000001&key=out%2F1.mp4&source=${SOURCE}`);
    expect(mediaPath({ kind: 'task', id: '7f3c2a10-0000-4000-8000-000000000001' }, 'out/1.mp4', null)).not.toContain('source');
    expect(parseMediaSource(SOURCE.toUpperCase())).toBe(SOURCE);
    expect(parseMediaSource('not-an-id')).toBeNull();
    expect(parseMediaSource(null)).toBeNull();
  });
});

