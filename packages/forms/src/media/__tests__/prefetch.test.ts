import { describe, expect, it } from 'vitest';
import { prefetchParts, type PrefetchDocument } from '../prefetch';

function fakeDocument() {
  const head: { rel: string; href: string }[] = [];
  const doc: PrefetchDocument = {
    head: { appendChild: (node) => head.push(node as { rel: string; href: string }) },
    createElement: () => {
      const link = {
        rel: '',
        href: '',
        remove: () => {
          head.splice(head.indexOf(link), 1);
        },
      };
      return link;
    },
  };
  return { doc, head };
}

describe('prefetchParts', () => {
  it('hints each file of the next task once, skips inline text, and drops the hints when asked', () => {
    const { doc, head } = fakeDocument();
    const drop = prefetchParts(
      [
        { modality: 'video', name: 'a.mp4', src: '/api/media?key=a' },
        { modality: 'video', name: 'a.mp4', src: '/api/media?key=a' },
        { modality: 'text', name: 'prompt', text: 'inline' },
        { modality: 'image', name: 'b.jpg', src: '/api/media?key=b' },
      ],
      doc,
    );
    expect(head).toEqual([
      expect.objectContaining({ rel: 'prefetch', href: '/api/media?key=a' }),
      expect.objectContaining({ rel: 'prefetch', href: '/api/media?key=b' }),
    ]);
    drop();
    expect(head).toEqual([]);
  });
});
