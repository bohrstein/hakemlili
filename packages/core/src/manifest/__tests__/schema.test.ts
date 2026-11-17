import { describe, expect, it } from 'vitest';
import {
  MANIFEST_LIMITS as L,
  PROBLEM_CODES,
  manifestItemSchema,
  parseManifestLine,
  type ProblemCode,
} from '../schema';

const parse = (value: unknown, line = 1) => parseManifestLine(JSON.stringify(value), line);

/** The first problem of a line, or null when the line is an item. */
function problemOf(value: unknown) {
  const parsed = parse(value, 7);
  return 'problem' in parsed ? parsed.problem : null;
}

const item = (extra: Record<string, unknown> = {}) => ({ id: 'p-1', ...extra });
const out = (part: Record<string, unknown>) => item({ output: [part] });
const inp = (part: Record<string, unknown>) => item({ inputs: [part] });
const field = (value: unknown) => item({ fields: { k: value } });

describe('a valid line', () => {
  it('reads the example item of the content model', () => {
    const example = {
      id: 'p-0412-a',
      case: 'p-0412',
      variant: 'model-a',
      output: [{ type: 'video', path: 'runs/a/p-0412.mp4' }],
      inputs: [
        { role: 'prompt', type: 'text', text: 'A woman explains the product in a kitchen...' },
        { role: 'first_frame', type: 'image', path: 'refs/p-0412.jpg' },
      ],
      fields: { family: 'ugc', duration_s: 8, language: 'tr', difficulty: 'L3' },
    };
    expect(parse(example, 3)).toEqual({ line: 3, item: example });
  });

  it('fills in defaults for output, inputs and fields', () => {
    expect(parse({ id: 'p-1' })).toEqual({ line: 1, item: { id: 'p-1', output: [], inputs: [], fields: {} } });
  });

  it('keeps the id exactly as given, without trimming', () => {
    expect(parse({ id: ' p 1 ' })).toMatchObject({ item: { id: ' p 1 ' } });
  });

  it('exposes the same rules through the schema', () => {
    expect(manifestItemSchema.safeParse({ id: 'a' }).success).toBe(true);
    expect(manifestItemSchema.safeParse({}).success).toBe(false);
  });

  it('accepts a mime, a format and a text file part', () => {
    const parsed = parse(
      item({
        output: [
          { type: 'audio', path: 'a/b.mp3', mime: 'audio/mpeg' },
          { type: 'text', path: 'a/b.md', format: 'markdown' },
          { type: 'text', text: 'hello', format: 'code' },
        ],
      }),
    );
    expect(parsed).toMatchObject({ item: { output: [{ type: 'audio' }, { type: 'text', path: 'a/b.md' }, { text: 'hello' }] } });
  });

  it('names every problem code once', () => {
    expect(new Set(PROBLEM_CODES).size).toBe(PROBLEM_CODES.length);
    expect(PROBLEM_CODES).toHaveLength(11);
  });
});

describe('whole-line problems', () => {
  const cases: [string, string, ProblemCode][] = [
    ['text that is not json', '{"id": ', 'json'],
    ['an empty line', '', 'json'],
    ['an array', '[1]', 'not_an_object'],
    ['a string', '"x"', 'not_an_object'],
    ['null', 'null', 'not_an_object'],
    ['a number', '3', 'not_an_object'],
  ];
  it.each(cases)('reports %s as %s without an at', (_name, text, code) => {
    expect(parseManifestLine(text, 4)).toEqual({ line: 4, problem: { line: 4, code } });
  });
});

describe('problems with their code and position', () => {
  const cases: [string, unknown, ProblemCode, string | undefined][] = [
    ['a missing id', {}, 'missing', 'id'],
    ['an id of the wrong type', { id: 5 }, 'wrong_type', 'id'],
    ['an empty id', { id: '' }, 'bad_value', 'id'],
    ['a blank id', { id: '   ' }, 'bad_value', 'id'],
    ['an id that is too long', { id: 'a'.repeat(L.idLength + 1) }, 'too_long', 'id'],
    ['a blank case', item({ case: ' ' }), 'bad_value', 'case'],
    ['a case that is too long', item({ case: 'a'.repeat(L.caseLength + 1) }), 'too_long', 'case'],
    ['a case that is null', item({ case: null }), 'wrong_type', 'case'],
    ['a blank variant', item({ variant: '\t' }), 'bad_value', 'variant'],
    ['a variant that is too long', item({ variant: 'a'.repeat(L.variantLength + 1) }), 'too_long', 'variant'],
    ['an unknown top-level key', item({ colour: 'red' }), 'unknown_key', 'colour'],
    ['output that is not a list', item({ output: 'x' }), 'wrong_type', 'output'],
    ['a part that is not an object', item({ output: ['x'] }), 'wrong_type', 'output.0'],
    ['a part without a type', out({ path: 'a.png' }), 'missing', 'output.0.type'],
    ['a part of an unknown type', out({ type: 'pdf', path: 'a.pdf' }), 'bad_value', 'output.0.type'],
    ['a media part without a path', out({ type: 'image' }), 'missing', 'output.0.path'],
    ['a path that climbs out', out({ type: 'image', path: '../a.png' }), 'bad_path', 'output.0.path'],
    ['an address with a bad bucket', out({ type: 'video', path: 's3://b/a.mp4' }), 'bad_path', 'output.0.path'],
    ['an address of another scheme', out({ type: 'video', path: 'https://example.com/a.mp4' }), 'bad_path', 'output.0.path'],
    ['an absolute path', out({ type: 'video', path: '/a.mp4' }), 'bad_path', 'output.0.path'],
    ['an input path that is bad', inp({ role: 'ref', type: 'image', path: 'a/./b.png' }), 'bad_path', 'inputs.0.path'],
    ['a text file part with a bad path', out({ type: 'text', path: 'a//b.txt' }), 'bad_path', 'output.0.path'],
    ['a path of the wrong type', out({ type: 'image', path: 4 }), 'wrong_type', 'output.0.path'],
    ['a bad mime', out({ type: 'image', path: 'a.png', mime: 'application/pdf' }), 'bad_value', 'output.0.mime'],
    ['an unknown key in a part', out({ type: 'image', path: 'a.png', alt: 'x' }), 'unknown_key', 'output.0.alt'],
    ['text on a media part', out({ type: 'image', path: 'a.png', text: 'x' }), 'unknown_key', 'output.0.text'],
    ['a mime on a text part', out({ type: 'text', text: 'x', mime: 'text/plain' }), 'unknown_key', 'output.0.mime'],
    ['a role on an output part', out({ role: 'prompt', type: 'text', text: 'x' }), 'unknown_key', 'output.0.role'],
    ['text and path together', out({ type: 'text', text: 'x', path: 'a.txt' }), 'bad_value', 'output.0'],
    ['a text part with neither', out({ type: 'text' }), 'bad_value', 'output.0'],
    ['text that is too long', out({ type: 'text', text: 'a'.repeat(L.textLength + 1) }), 'too_long', 'output.0.text'],
    ['a bad format', out({ type: 'text', text: 'x', format: 'html' }), 'bad_value', 'output.0.format'],
    ['an input without a role', inp({ type: 'text', text: 'x' }), 'missing', 'inputs.0.role'],
    ['an input role in capitals', inp({ role: 'Prompt', type: 'text', text: 'x' }), 'bad_value', 'inputs.0.role'],
    ['an input role of the wrong type', inp({ role: 1, type: 'text', text: 'x' }), 'wrong_type', 'inputs.0.role'],
    [
      'an input role that is too long',
      inp({ role: 'a'.repeat(L.roleLength + 1), type: 'text', text: 'x' }),
      'bad_value',
      'inputs.0.role',
    ],
    ['a problem in the second input', item({ inputs: [{ role: 'a', type: 'text', text: 'x' }, { role: 'B', type: 'text', text: 'x' }] }), 'bad_value', 'inputs.1.role'],
    ['too many output parts', item({ output: Array.from({ length: L.partsPerSlot + 1 }, () => ({ type: 'text', text: 'x' })) }), 'bad_value', 'output'],
    ['fields that are a list', item({ fields: [] }), 'wrong_type', 'fields'],
    ['a bad field key', item({ fields: { '1a': 1 } }), 'bad_value', 'fields.1a'],
    ['a field key that is too long', item({ fields: { ['a'.repeat(L.fieldKeyLength + 1)]: 1 } }), 'bad_value', `fields.${'a'.repeat(L.fieldKeyLength + 1)}`],
    ['a nested object value', field({ a: 1 }), 'bad_value', 'fields.k'],
    ['a list holding a list', field([[1]]), 'bad_value', 'fields.k.0'],
    ['a list holding an object', field([1, {}]), 'bad_value', 'fields.k.1'],
    ['a string value that is too long', field('a'.repeat(L.fieldStringLength + 1)), 'too_long', 'fields.k'],
    ['a list string that is too long', field(['a', 'a'.repeat(L.fieldStringLength + 1)]), 'too_long', 'fields.k.1'],
    ['a list that is too long', field(Array.from({ length: L.listLength + 1 }, () => 1)), 'bad_value', 'fields.k'],
  ];

  it.each(cases)('reports %s', (_name, value, code, at) => {
    expect(problemOf(value)).toEqual({ line: 7, code, ...(at === undefined ? {} : { at }) });
  });

  it('reports only the first problem of a line', () => {
    const problem = problemOf({ id: '', case: '', variant: '' });
    expect(problem).toEqual({ line: 7, code: 'bad_value', at: 'id' });
  });

  it('reports an infinite number as a bad value', () => {
    expect(parseManifestLine('{"id":"a","fields":{"k":1e999}}', 2)).toEqual({
      line: 2,
      problem: { line: 2, code: 'bad_value', at: 'fields.k' },
    });
  });

  it('covers every problem code the line parser can give', () => {
    const seen = new Set(cases.map((c) => c[2]));
    for (const code of ['json', 'not_an_object', ...seen] as ProblemCode[]) expect(PROBLEM_CODES).toContain(code);
    for (const code of PROBLEM_CODES) {
      // Produced by the chunk reader instead: see chunk.test.ts.
      if (['encoding', 'line_too_long', 'duplicate_id'].includes(code)) continue;
      expect(code === 'json' || code === 'not_an_object' || seen.has(code)).toBe(true);
    }
  });
});

describe('limits at their edge', () => {
  const passes = (value: unknown) => expect(problemOf(value)).toBeNull();

  it('accepts an id, case and variant of exactly the limit', () => {
    passes({ id: 'a'.repeat(L.idLength), case: 'b'.repeat(L.caseLength), variant: 'c'.repeat(L.variantLength) });
  });

  it('accepts a role of exactly the limit', () => {
    passes(inp({ role: 'a'.repeat(L.roleLength), type: 'text', text: 'x' }));
  });

  it('accepts text of exactly the limit and an empty text', () => {
    passes(out({ type: 'text', text: 'a'.repeat(L.textLength) }));
    passes(out({ type: 'text', text: '' }));
  });

  it('accepts exactly the most parts per slot', () => {
    const parts = Array.from({ length: L.partsPerSlot }, () => ({ type: 'text', text: 'x' }));
    passes(item({ output: parts }));
    passes(item({ inputs: parts.map((p) => ({ ...p, role: 'r' })) }));
  });

  it('rejects one input part over the limit', () => {
    const parts = Array.from({ length: L.partsPerSlot + 1 }, () => ({ role: 'r', type: 'text', text: 'x' }));
    expect(problemOf(item({ inputs: parts }))).toMatchObject({ code: 'bad_value', at: 'inputs' });
  });

  it('accepts exactly the most fields and one over fails', () => {
    const make = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i]));
    passes(item({ fields: make(L.fields) }));
    expect(problemOf(item({ fields: make(L.fields + 1) }))).toMatchObject({ code: 'bad_value', at: 'fields' });
  });

  it('accepts a field key of exactly the limit', () => {
    passes(item({ fields: { ['a'.repeat(L.fieldKeyLength)]: 1 } }));
  });

  it('accepts a string of exactly the limit and a list of exactly the limit', () => {
    passes(field('a'.repeat(L.fieldStringLength)));
    passes(field(Array.from({ length: L.listLength }, () => 'x')));
  });

  it('accepts a path of exactly 1,024 characters and rejects one more', () => {
    const path = (n: number) => `${'a'.repeat(n - 4)}.png`;
    passes(out({ type: 'image', path: path(1024) }));
    expect(problemOf(out({ type: 'image', path: path(1025) }))).toMatchObject({ code: 'bad_path' });
  });
});

describe('field values', () => {
  it.each([
    ['a string', 'x'],
    ['an integer', 8],
    ['a decimal', 0.5],
    ['a negative number', -3],
    ['true', true],
    ['false', false],
    ['null', null],
    ['an empty list', []],
    ['a mixed list of scalars', ['a', 1, true, null]],
  ])('accepts %s', (_name, value) => {
    expect(parse(field(value))).toMatchObject({ item: { fields: { k: value } } });
  });

  it('accepts the key shapes of the content model', () => {
    const fields = { _a: 1, 'duration.s': 2, 'a-b': 3, Z9: 4 };
    expect(parse(item({ fields }))).toMatchObject({ item: { fields } });
  });
});

describe('text parts', () => {
  it('accepts inline text on its own', () => {
    expect(problemOf(out({ type: 'text', text: 'hello' }))).toBeNull();
  });

  it('accepts a file on its own', () => {
    expect(problemOf(out({ type: 'text', path: 'prompts/p-0412.txt' }))).toBeNull();
  });

  it('refuses both and neither with the part as the position', () => {
    expect(problemOf(inp({ role: 'r', type: 'text', text: 'x', path: 'a.txt' }))).toMatchObject({ code: 'bad_value', at: 'inputs.0' });
    expect(problemOf(inp({ role: 'r', type: 'text' }))).toMatchObject({ code: 'bad_value', at: 'inputs.0' });
  });
});

describe('paths', () => {
  it('allows spaces and non-ASCII letters', () => {
    expect(problemOf(out({ type: 'image', path: 'runs/a/çalışma 1.png' }))).toBeNull();
  });

  it.each(['a\\b.png', 'a/b.png?x=1', 'a/%2e%2e/b.png', 'a/\u0000b.png', ''])('rejects %j', (path) => {
    expect(problemOf(out({ type: 'image', path }))).toMatchObject({ code: 'bad_path', at: 'output.0.path' });
  });
});

describe('a path as a full address (D-040)', () => {
  it('takes a file in another bucket, S3 or Cloud Storage, for the database to match to a connection', () => {
    const line = parse({ id: 'a', output: [{ type: 'video', path: 's3://example-bucket/runs/a.mp4' }], inputs: [{ role: 'first_frame', type: 'image', path: 'gs://example-images/refs/a.jpg' }] });
    expect(line).toMatchObject({ item: { output: [{ type: 'video', path: 's3://example-bucket/runs/a.mp4' }], inputs: [{ path: 'gs://example-images/refs/a.jpg' }] } });
  });
});

