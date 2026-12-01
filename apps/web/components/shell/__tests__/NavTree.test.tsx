import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { consoleNav, type ConsoleNavId } from '@/lib/nav';
import { NavTree } from '../NavTree';

/** What a keyboard and a screen reader are given by the sidebar, read from the HTML it renders. Looks are checked in the browser. */
const labels: Record<ConsoleNavId, string> = {
  studies: 'Çalışmalar',
  reports: 'Raporlar',
  panel: 'Panel',
  data: 'Veri',
  datasets: 'Veri setleri',
  connections: 'Bağlantılar',
  settings: 'Ayarlar',
  members: 'Üyeler',
  keys: 'API anahtarları',
};
const nav = consoleNav('acme', { managesKeys: true });

function render(pathname: string, { collapsed = false, open = [] as string[] } = {}) {
  return renderToStaticMarkup(<NavTree nav={nav} labels={labels} pathname={pathname} collapsed={collapsed} openGroups={open} onToggleGroup={() => {}} idPrefix="s" label="Bölümler" />);
}
const tag = (markup: string, pattern: RegExp) => pattern.exec(markup)?.[0] ?? '';

describe('NavTree, expanded', () => {
  it('is one labelled navigation with a link for every section', () => {
    const markup = render('/c/acme/panel');
    expect(markup).toMatch(/^<nav aria-label="Bölümler"/);
    for (const href of ['/c/acme/studies', '/c/acme/reports', '/c/acme/panel']) expect(markup).toContain(`href="${href}"`);
  });

  it('marks the page you are on, and only it', () => {
    const markup = render('/c/acme/studies/abc/details');
    expect(markup.match(/aria-current="page"/g)).toHaveLength(1);
    expect(tag(markup, /<a[^>]*aria-current="page"[^>]*>/)).toContain('href="/c/acme/studies"');
  });

  it('makes a group a button that says whether it is open and what it controls', () => {
    const closed = render('/c/acme/panel');
    const data = tag(closed, /<button[^>]*aria-controls="s-data"[^>]*>/);
    expect(data).toContain('aria-expanded="false"');
    expect(data).toContain('aria-controls="s-data"');
    expect(data).toContain('type="button"');
    expect(closed).toMatch(/<ul id="s-data" hidden=""/);

    const open = render('/c/acme/panel', { open: ['data'] });
    expect(tag(open, /<button[^>]*aria-controls="s-data"[^>]*>/)).toContain('aria-expanded="true"');
    expect(open).not.toMatch(/<ul id="s-data" hidden=""/);
  });

  it('lists the pages of a group without icons, and marks the current one', () => {
    const markup = render('/c/acme/data/connections', { open: ['data'] });
    const list = /<ul id="s-data"[^>]*>(.*?)<\/ul>/.exec(markup)?.[1] ?? '';
    expect(list).not.toContain('<svg');
    expect(list).toContain('href="/c/acme/data/datasets"');
    expect(tag(list, /<a[^>]*aria-current="page"[^>]*>/)).toContain('href="/c/acme/data/connections"');
  });

  it('has no API keys page for a person who does not manage keys, and keeps Settings a group', () => {
    const markup = renderToStaticMarkup(
      <NavTree nav={consoleNav('acme', { managesKeys: false })} labels={labels} pathname="/c/acme/panel" collapsed={false} openGroups={['settings']} onToggleGroup={() => {}} idPrefix="s" label="Bölümler" />,
    );
    expect(markup).toContain('aria-controls="s-settings"');
    expect(markup).toContain('href="/c/acme/settings/members"');
    expect(markup).not.toContain('/settings/keys');
  });

  it('turns a group\'s words blue when the page is inside it', () => {
    expect(tag(render('/c/acme/data/datasets'), /<button[^>]*aria-controls="s-data"[^>]*>/)).toContain('text-nav');
    expect(tag(render('/c/acme/panel'), /<button[^>]*aria-controls="s-data"[^>]*>/)).not.toContain('bg-select');
  });
});

describe('NavTree, as a rail', () => {
  it('keeps every row\'s name for a screen reader and gives it as a tooltip', () => {
    const markup = render('/c/acme/panel', { collapsed: true });
    expect(markup).toContain('<span class="sr-only">Çalışmalar</span>');
    expect(tag(markup, /<a[^>]*href="\/c\/acme\/studies"[^>]*>/)).toContain('title="Çalışmalar"');
    expect(tag(markup, /<button[^>]*title="Veri"[^>]*>/)).toContain('type="button"');
  });

  it('shows no pages of a group, and does not claim to control them', () => {
    const markup = render('/c/acme/data/datasets', { collapsed: true, open: ['data'] });
    expect(markup).not.toContain('/c/acme/data/datasets');
    expect(markup).not.toContain('aria-controls');
    expect(markup).toContain('aria-expanded="false"');
  });

  it('fills the group that holds the current page, as it fills a page', () => {
    const markup = render('/c/acme/settings/members', { collapsed: true });
    expect(tag(markup, /<button[^>]*title="Ayarlar"[^>]*>/)).toContain('bg-select');
    expect(tag(markup, /<button[^>]*title="Veri"[^>]*>/)).not.toContain('bg-select');
  });
});
