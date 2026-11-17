import type { ViewPart } from './types';

/** What prefetching needs from a document; the real `document`, or a stand-in in a test. */
export type PrefetchDocument = { head: { appendChild(node: unknown): unknown }; createElement(tag: 'link'): { rel: string; href: string; remove(): void } };

/**
 * Asks the browser to fetch the next task's files while the reviewer works on this one (docs/product/content-model.md).
 * Low priority, from the cache later. Inline text needs nothing. Returns a function that drops the hints.
 */
export function prefetchParts(parts: readonly ViewPart[], doc: PrefetchDocument): () => void {
  const seen = new Set<string>();
  const links: { remove(): void }[] = [];
  for (const part of parts) {
    if (!part.src || seen.has(part.src)) continue;
    seen.add(part.src);
    const link = doc.createElement('link');
    link.rel = 'prefetch';
    link.href = part.src;
    doc.head.appendChild(link);
    links.push(link);
  }
  return () => {
    for (const link of links) link.remove();
  };
}
