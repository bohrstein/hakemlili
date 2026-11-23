import type { Locale } from '@hakemli/core';
import { COLORS, type ColorToken } from '@hakemli/ui/tokens';
import en from '../messages/en.json';
import tr from '../messages/tr.json';
import { PAGE_CSP } from './csp';

/**
 * The few pages a visitor sees when there is no report to show. They name nothing: no report, no sender, no reason
 * beyond what the visitor can act on. An unknown, malformed, revoked and expired link get the same bytes (ported from
 * eval-share's `lib/pages.ts`; the words come from the share catalogs).
 */
const KINDS = {
  gone: { status: 404, words: 'notFound' },
  unavailable: { status: 503, words: 'error' },
  // What a link preview (Slack, a chat app) gets, so the report's title never shows up in a chat.
  preview: { status: 200, words: 'preview' },
} as const;

export type PageKind = keyof typeof KINDS;

const CATALOGS = { tr, en } as const;

/** The design tokens these pages use, as CSS variables of one theme (the pages cannot load the app's stylesheet). */
const USED: ColorToken[] = ['canvas', 'surface', 'line', 'ink', 'muted'];
const palette = (theme: 'light' | 'dark') => USED.map((token) => `--${token}:${COLORS[token][theme]}`).join(';');

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function pageHtml(kind: PageKind, locale: Locale): string {
  const words = CATALOGS[locale][KINDS[kind].words];
  const title = escape(words.title);
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${title}</title>
<style>
:root{color-scheme:light dark;${palette('light')}}
@media (prefers-color-scheme:dark){:root{${palette('dark')}}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--canvas);color:var(--ink);
  font:15px/1.6 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
main{max-width:26rem;background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:24px 28px}
h1{margin:0 0 8px;font:400 24px/1.2 "Newsreader",Georgia,"Times New Roman",serif}
p{margin:0;color:var(--muted)}
</style></head>
<body><main><h1>${title}</h1><p>${escape(words.body)}</p></main></body></html>`;
}

export function page(kind: PageKind, locale: Locale, extra: Record<string, string> = {}): Response {
  return new Response(pageHtml(kind, locale), {
    status: KINDS[kind].status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': PAGE_CSP, ...extra },
  });
}

/** Link-preview fetchers and crawlers. They get the neutral preview page and do not count as an opening. */
const PREVIEW_AGENT = /bot\b|bot\/|crawler|spider|preview|facebookexternalhit|embedly|whatsapp|pagerenderer|googleother|vkshare/i;

export function isPreviewAgent(userAgent: string | null): boolean {
  return !!userAgent && PREVIEW_AGENT.test(userAgent);
}
