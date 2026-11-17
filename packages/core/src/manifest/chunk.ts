/**
 * Reading a manifest in byte ranges (`docs/product/content-model.md`, "Manifest"). A caller reads a range of the file,
 * hands it here, and continues at `consumed`; only complete lines are parsed, so a range may end anywhere, even inside a
 * multi-byte character.
 */
import { MANIFEST_LIMITS, parseManifestLine, type ParsedLine } from './schema';

const NEWLINE = 0x0a;
const RETURN = 0x0d;

export type ChunkOptions = { firstLine: number; atStart: boolean; atEnd: boolean; skipping: boolean };
export type ChunkResult = { lines: ParsedLine[]; consumed: number; linesRead: number; skipping: boolean };

function problem(line: number, code: 'line_too_long' | 'encoding' | 'duplicate_id'): ParsedLine {
  return { line, problem: { line, code } };
}

/**
 * Bytes of a manifest starting at a line boundary (or inside a too-long line when `skipping`). Parses every complete
 * line and says how far it got, so a caller reading the file in byte ranges can continue exactly where this stopped.
 */
export function readManifestChunk(bytes: Uint8Array, options: ChunkOptions): ChunkResult {
  const { firstLine, atStart, atEnd } = options;
  const limit = MANIFEST_LIMITS.lineBytes;
  const lines: ParsedLine[] = [];
  let pos = 0;
  let linesRead = 0;

  if (options.skipping) {
    const nl = bytes.indexOf(NEWLINE);
    if (nl < 0) return { lines, consumed: bytes.length, linesRead: 0, skipping: true };
    pos = nl + 1;
    linesRead = 1;
  } else if (atStart && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    pos = 3;
  }

  const lastNewline = bytes.lastIndexOf(NEWLINE);
  if (!atEnd && lastNewline < 0) {
    // No complete line at all: either it is too long to ever fit, or the caller should read a bigger range.
    if (bytes.length >= limit) {
      return { lines: [problem(firstLine, 'line_too_long')], consumed: bytes.length, linesRead: 0, skipping: true };
    }
    return { lines, consumed: 0, linesRead: 0, skipping: false };
  }

  const end = atEnd ? bytes.length : lastNewline + 1;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const seen = new Set<string>();

  while (pos < end) {
    const nl = bytes.indexOf(NEWLINE, pos);
    const lineEnd = nl < 0 || nl >= end ? end : nl;
    const number = firstLine + linesRead;
    linesRead++;
    const start = pos;
    pos = lineEnd + 1;

    if (lineEnd - start > limit) {
      lines.push(problem(number, 'line_too_long'));
      continue;
    }
    const contentEnd = lineEnd > start && bytes[lineEnd - 1] === RETURN ? lineEnd - 1 : lineEnd;
    let text: string;
    try {
      text = decoder.decode(bytes.subarray(start, contentEnd));
    } catch {
      lines.push(problem(number, 'encoding'));
      continue;
    }
    if (text.trim() === '') continue;

    const parsed = parseManifestLine(text, number);
    if ('item' in parsed) {
      if (seen.has(parsed.item.id)) {
        lines.push(problem(number, 'duplicate_id'));
        continue;
      }
      seen.add(parsed.item.id);
    }
    lines.push(parsed);
  }

  return { lines, consumed: end, linesRead, skipping: false };
}
