import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inlineScriptHashes } from '../scripts';

const sha = (s: string) => `sha256-${createHash('sha256').update(s).digest('base64')}`;

describe('parity: eval-share', () => {
  it('hashes the exact body of every inline script and skips external ones', () => {
    const body = '\nconsole.log(1);\n';
    const html = `<script src="/x.js"></script><script>${body}</script><SCRIPT type="module">a()</SCRIPT>`;
    expect(inlineScriptHashes(html)).toEqual([sha(body), sha('a()')]);
  });
});

describe('inlineScriptHashes', () => {
  it('hashes an empty script, keeps the order and the repeats, and finds none in a page without scripts', () => {
    expect(inlineScriptHashes('<script></script><p>x</p><script>b()</script><script>b()</script>')).toEqual([sha(''), sha('b()'), sha('b()')]);
    expect(inlineScriptHashes('<p>no scripts</p>')).toEqual([]);
  });
});
