'use client';

import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';
import { Segmented } from '@hakemli/ui';
import { parseTheme, themeCookie, type ThemeChoice as Choice } from '@/lib/theme';

// The page's theme is the `data-theme` on its root: watch it, so the control shows what the page is.
function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

const current = (): Choice => parseTheme(document.documentElement.dataset.theme) ?? 'system';

/**
 * The person's own theme: the system's, paper or the room. It applies at once and is kept in a cookie, so the next
 * page arrives already in it. The desk stays the room whatever is chosen here.
 */
export function ThemeChoice() {
  const t = useTranslations('console.user.theme');
  const choice = useSyncExternalStore(subscribe, current, (): Choice => 'system');

  function choose(next: Choice) {
    document.cookie = themeCookie(next, { secure: window.location.protocol === 'https:' });
    if (next === 'system') delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
  }

  return (
    <div className="flex flex-col gap-2 px-2 pt-1 pb-2.5">
      <span className="text-[0.8125rem] text-muted">{t('label')}</span>
      <Segmented
        label={t('label')}
        value={choice}
        onChange={choose}
        stretch
        options={[
          { value: 'system', label: t('system') },
          { value: 'light', label: t('light') },
          { value: 'dark', label: t('dark') },
        ]}
      />
    </div>
  );
}
