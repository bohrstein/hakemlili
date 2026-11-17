import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { wordDiff } from '@hakemli/core';
import { TextView } from '../TextView';
import { LABELS } from './labels';

const html = (text: string, format: 'plain' | 'markdown' | 'code', pieces?: ReturnType<typeof wordDiff>['a']) =>
  renderToStaticMarkup(<TextView text={text} format={format} pieces={pieces} labels={LABELS} />);

describe('TextView', () => {
  it('renders markdown without raw HTML, scripts or images', () => {
    const out = html('# Başlık\n\n**kalın** <b>ham</b><script>alert(1)</script>\n\n![x](https://tracker.example/p.png)\n\n[link](https://example.com)', 'markdown');
    expect(out).toContain('<strong>kalın</strong>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<b>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('tracker.example');
    expect(out).toContain('rel="noopener noreferrer nofollow"');
  });

  it('keeps plain text and code as written', () => {
    expect(html('<b>not bold</b>\n  indented', 'plain')).toContain('&lt;b&gt;not bold&lt;/b&gt;\n  indented');
    expect(html('def f():\n\treturn 1', 'code')).toContain('<pre');
  });

  it('highlights only the words this side of a pair has, and says so to a screen reader', () => {
    const diff = wordDiff('yarın kargoda', 'bugün kargoda');
    const out = html('yarın kargoda', 'plain', diff.a);
    expect(out).toContain(`<mark class="rounded-sm bg-line-strong/60 text-ink" title="${LABELS.onlyHere}">yarın </mark>`);
    expect(out).toContain('<span>kargoda</span>');
  });
});
