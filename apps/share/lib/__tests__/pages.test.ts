import { describe, expect, it } from 'vitest';
import { isPreviewAgent, page, pageHtml } from '../pages';

describe('parity: eval-share pages', () => {
  it('names nothing on the page for a dead link, in either language', () => {
    for (const locale of ['tr', 'en'] as const) {
      const html = pageHtml('gone', locale);
      expect(html).toContain('noindex');
      expect(html).not.toContain('<script');
      expect(html).toContain(`lang="${locale}"`);
    }
    expect(pageHtml('gone', 'tr')).toContain('Link geçersiz');
  });

  it('answers with the status a visitor can act on, never cached', () => {
    expect(page('gone', 'tr').status).toBe(404);
    expect(page('unavailable', 'tr').status).toBe(503);
    expect(page('preview', 'en').status).toBe(200);
    expect(page('gone', 'tr').headers.get('cache-control')).toBe('private, no-store');
  });

  it('tells link previews and crawlers from browsers', () => {
    expect(isPreviewAgent('Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)')).toBe(true);
    expect(isPreviewAgent('WhatsApp/2.23.20.0')).toBe(true);
    expect(isPreviewAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36')).toBe(false);
    expect(isPreviewAgent(null)).toBe(false);
  });
});
