import { describe, expect, it } from 'vitest';
import { MANIFEST_LIMITS, readManifestChunk, type ParsedLine } from '../index';

const enc = new TextEncoder();
const bytes = (text: string) => enc.encode(text);
const END = { firstLine: 1, atStart: true, atEnd: true, skipping: false };
const MORE = { ...END, atEnd: false };

const row = (id: string, extra: Record<string, unknown> = {}) => JSON.stringify({ id, ...extra });
const ids = (lines: ParsedLine[]) => lines.map((l) => ('item' in l ? l.item.id : `!${l.problem.code}`));

describe('reading whole lines', () => {
  it('parses every line and numbers them from the first line', () => {
    const text = `${row('a')}\n${row('b')}\n`;
    const result = readManifestChunk(bytes(text), { ...END, firstLine: 10 });
    expect(result.lines.map((l) => l.line)).toEqual([10, 11]);
    expect(ids(result.lines)).toEqual(['a', 'b']);
    expect(result).toMatchObject({ consumed: text.length, linesRead: 2, skipping: false });
  });

  it('gives an empty chunk nothing to do', () => {
    expect(readManifestChunk(new Uint8Array(0), END)).toEqual({ lines: [], consumed: 0, linesRead: 0, skipping: false });
    expect(readManifestChunk(new Uint8Array(0), MORE)).toEqual({ lines: [], consumed: 0, linesRead: 0, skipping: false });
  });

  it('removes a trailing carriage return from each line', () => {
    const result = readManifestChunk(bytes(`${row('a')}\r\n${row('b')}\r\n`), END);
    expect(ids(result.lines)).toEqual(['a', 'b']);
  });

  it('skips a byte order mark at the start and counts it as consumed', () => {
    const text = `${row('a')}\n`;
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes(text)]);
    const result = readManifestChunk(withBom, END);
    expect(ids(result.lines)).toEqual(['a']);
    expect(result.consumed).toBe(withBom.length);
  });

  it('counts blank and whitespace-only lines without producing anything for them', () => {
    const result = readManifestChunk(bytes(`\n${row('a')}\n  \t\n\r\n${row('b')}\n`), END);
    expect(result.lines.map((l) => [l.line, ids([l])[0]])).toEqual([
      [2, 'a'],
      [5, 'b'],
    ]);
    expect(result.linesRead).toBe(5);
  });

  it('reports a bad line with its line number and goes on', () => {
    const result = readManifestChunk(bytes(`${row('a')}\nnot json\n[1]\n${row('b')}\n`), END);
    expect(result.lines).toEqual([
      expect.objectContaining({ line: 1, item: expect.objectContaining({ id: 'a' }) }),
      { line: 2, problem: { line: 2, code: 'json' } },
      { line: 3, problem: { line: 3, code: 'not_an_object' } },
      expect.objectContaining({ line: 4, item: expect.objectContaining({ id: 'b' }) }),
    ]);
  });
});

describe('the end of a chunk', () => {
  const text = `${row('a')}\n${row('b')}`;

  it('leaves a final line without a newline for later when the file goes on', () => {
    const result = readManifestChunk(bytes(text), MORE);
    expect(ids(result.lines)).toEqual(['a']);
    expect(result).toMatchObject({ consumed: row('a').length + 1, linesRead: 1 });
  });

  it('reads a final line without a newline when the file ends', () => {
    const result = readManifestChunk(bytes(text), END);
    expect(ids(result.lines)).toEqual(['a', 'b']);
    expect(result).toMatchObject({ consumed: bytes(text).length, linesRead: 2 });
  });

  it('asks for a bigger range when there is no newline and the line may still fit', () => {
    const result = readManifestChunk(bytes(row('a')), MORE);
    expect(result).toEqual({ lines: [], consumed: 0, linesRead: 0, skipping: false });
  });

  it('continues exactly where it stopped when the caller reads in ranges', () => {
    const all = bytes(Array.from({ length: 50 }, (_, i) => `${row(`id-${i}`)}\n`).join(''));
    const seen: string[] = [];
    let offset = 0;
    let line = 1;
    while (offset < all.length) {
      const end = Math.min(offset + 97, all.length);
      const result = readManifestChunk(all.subarray(offset, end), {
        firstLine: line,
        atStart: offset === 0,
        atEnd: end === all.length,
        skipping: false,
      });
      if (result.consumed === 0 && end < all.length) {
        // Too small a range for one line: widen it, as a real caller does.
        const wider = readManifestChunk(all.subarray(offset, Math.min(offset + 400, all.length)), {
          firstLine: line,
          atStart: offset === 0,
          atEnd: offset + 400 >= all.length,
          skipping: false,
        });
        seen.push(...ids(wider.lines));
        offset += wider.consumed;
        line += wider.linesRead;
        continue;
      }
      seen.push(...ids(result.lines));
      offset += result.consumed;
      line += result.linesRead;
    }
    expect(seen).toEqual(Array.from({ length: 50 }, (_, i) => `id-${i}`));
    expect(line).toBe(51);
  });
});

describe('multi-byte characters and invalid bytes', () => {
  it.each([
    ['a two-byte letter', 'ş'],
    ['a four-byte emoji', '\u{1F600}'],
  ])('handles %s cut at a chunk boundary by re-reading', (_name, ch) => {
    const first = `${row('a', { fields: { note: ch } })}\n`;
    const second = `${row('b', { fields: { note: ch } })}\n`;
    const all = bytes(first + second);
    // Cut inside the second line, after the first byte of the character.
    const inside = bytes(first).length + bytes(row('b', { fields: { note: ch } })).indexOf(bytes(ch)[0]!) + 1;

    const head = readManifestChunk(all.subarray(0, inside), MORE);
    expect(ids(head.lines)).toEqual(['a']);
    expect(head.consumed).toBe(bytes(first).length);

    const rest = readManifestChunk(all.subarray(head.consumed), { ...END, firstLine: 2, atStart: false });
    expect(ids(rest.lines)).toEqual(['b']);
    expect(rest.lines[0]).toMatchObject({ item: { fields: { note: ch } } });
  });

  it('reads a multi-byte character that is whole', () => {
    const result = readManifestChunk(bytes(`${row('ş-\u{1F600}')}\n`), END);
    expect(ids(result.lines)).toEqual(['ş-\u{1F600}']);
  });

  it('reports an invalid UTF-8 byte as an encoding problem of that line only', () => {
    const bad = new Uint8Array([...bytes('{"id":"x'), 0xff, ...bytes('"}\n'), ...bytes(`${row('b')}\n`)]);
    const result = readManifestChunk(bad, END);
    expect(result.lines).toEqual([
      { line: 1, problem: { line: 1, code: 'encoding' } },
      expect.objectContaining({ line: 2, item: expect.objectContaining({ id: 'b' }) }),
    ]);
  });
});

describe('duplicate ids', () => {
  it('reports the later line of an id seen again, without a position', () => {
    const result = readManifestChunk(bytes(`${row('a')}\n${row('b')}\n${row('a')}\n`), END);
    expect(result.lines[2]).toEqual({ line: 3, problem: { line: 3, code: 'duplicate_id' } });
    expect(ids(result.lines)).toEqual(['a', 'b', '!duplicate_id']);
  });

  it('does not count a line that failed as having used its id', () => {
    const result = readManifestChunk(bytes(`${row('a', { colour: 1 })}\n${row('a')}\n`), END);
    expect(ids(result.lines)).toEqual(['!unknown_key', 'a']);
  });

  it('does not remember ids across calls: the database catches those', () => {
    const one = readManifestChunk(bytes(`${row('a')}\n`), END);
    const two = readManifestChunk(bytes(`${row('a')}\n`), { ...END, firstLine: 2, atStart: false });
    expect(ids(one.lines.concat(two.lines))).toEqual(['a', 'a']);
  });
});

describe('lines that are too long', () => {
  const limit = MANIFEST_LIMITS.lineBytes;
  const filler = (n: number) => new Uint8Array(n).fill(0x61);

  it('reports a long line inside a chunk and carries on with the next', () => {
    const long = bytes(`{"id":"${'a'.repeat(limit)}"}`);
    const all = new Uint8Array([...long, 0x0a, ...bytes(`${row('b')}\n`)]);
    const result = readManifestChunk(all, END);
    expect(result.lines).toEqual([
      { line: 1, problem: { line: 1, code: 'line_too_long' } },
      expect.objectContaining({ line: 2, item: expect.objectContaining({ id: 'b' }) }),
    ]);
    expect(result).toMatchObject({ linesRead: 2, skipping: false });
  });

  it('accepts a line of exactly the limit in bytes', () => {
    const build = (last: number) =>
      row('x', { output: [...Array.from({ length: 26 }, () => ({ type: 'text', text: 'a'.repeat(20_000) })), { type: 'text', text: 'a'.repeat(last) }] });
    const line = build(limit - bytes(build(0)).length);
    expect(bytes(line).length).toBe(limit);
    const result = readManifestChunk(bytes(`${line}\n`), END);
    expect(ids(result.lines)).toEqual(['x']);
  });

  it('counts the limit in bytes, not characters', () => {
    const line = `{"id":"${'ş'.repeat(limit / 2)}"}`;
    expect(line.length).toBeLessThan(limit);
    const result = readManifestChunk(bytes(`${line}\n`), END);
    expect(ids(result.lines)).toEqual(['!line_too_long']);
  });

  it('skips a line across three calls and then reads on', () => {
    // 1: the first range holds no newline and fills the limit.
    const first = readManifestChunk(filler(limit), { ...MORE, firstLine: 5 });
    expect(first).toEqual({
      lines: [{ line: 5, problem: { line: 5, code: 'line_too_long' } }],
      consumed: limit,
      linesRead: 0,
      skipping: true,
    });

    // 2: still inside the line.
    const second = readManifestChunk(filler(limit), { firstLine: 5, atStart: false, atEnd: false, skipping: true });
    expect(second).toEqual({ lines: [], consumed: limit, linesRead: 0, skipping: true });

    // 3: the line ends; the next line is number 6.
    const tail = new Uint8Array([...filler(100), 0x0a, ...bytes(`${row('ok')}\n`)]);
    const third = readManifestChunk(tail, { firstLine: 5, atStart: false, atEnd: true, skipping: true });
    expect(third.lines).toEqual([expect.objectContaining({ line: 6, item: expect.objectContaining({ id: 'ok' }) })]);
    expect(third).toMatchObject({ consumed: tail.length, linesRead: 2, skipping: false });
  });

  it('skips up to the first newline and nothing more when skipping with no lines after it', () => {
    const result = readManifestChunk(new Uint8Array([...filler(10), 0x0a]), { ...MORE, skipping: true, atStart: false });
    expect(result).toEqual({ lines: [], consumed: 11, linesRead: 1, skipping: false });
  });

  it('does not take a short chunk without a newline for a long line', () => {
    expect(readManifestChunk(filler(limit - 1), MORE)).toMatchObject({ consumed: 0, skipping: false, lines: [] });
  });
});

describe('speed', () => {
  it('reads 10,000 typical lines well within a generous bound', () => {
    const lines = Array.from({ length: 10_000 }, (_, i) =>
      row(`p-${i}`, {
        case: `c-${i >> 1}`,
        variant: i % 2 ? 'model-a' : 'model-b',
        output: [{ type: 'video', path: `runs/a/p-${i}.mp4` }],
        inputs: [
          { role: 'prompt', type: 'text', text: 'A woman explains the product in a kitchen, then walks to the window.' },
          { role: 'first_frame', type: 'image', path: `refs/p-${i}.jpg` },
        ],
        fields: { family: 'ugc', duration_s: 8, language: 'tr', difficulty: 'L3' },
      }),
    );
    const all = bytes(`${lines.join('\n')}\n`);
    const started = performance.now();
    const result = readManifestChunk(all, END);
    const elapsed = performance.now() - started;
    expect(result.lines).toHaveLength(10_000);
    expect(result.lines.every((l) => 'item' in l)).toBe(true);
    expect(elapsed).toBeLessThan(3_000);
  });
});
