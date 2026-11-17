import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { LOCALES, compareCatalogs } from '@hakemli/core';
import en from '../../messages/en.json';
import tr from '../../messages/tr.json';

describe('message catalogs', () => {
  it('has a catalog for every locale we ship', () => {
    expect(Object.keys({ tr, en }).sort()).toEqual([...LOCALES].sort());
  });

  it('has the same keys, a text for each, and the same arguments in Turkish and English', () => {
    expect(compareCatalogs({ tr, en })).toEqual([]);
  });

  it('formats plurals and numbers the Turkish way inside a message', () => {
    const messages = { tasks: '{count, plural, =0 {Görev yok} other {# görev}}', share: '{ratio, number, percent}' };
    const t = createTranslator({ locale: 'tr', messages });
    expect(t('tasks', { count: 0 })).toBe('Görev yok');
    expect(t('tasks', { count: 1 })).toBe('1 görev');
    expect(t('tasks', { count: 1250 })).toBe('1.250 görev');
    expect(t('share', { ratio: 0.42 })).toBe('%42');
  });
});
