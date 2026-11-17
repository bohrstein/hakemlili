import { describe, expect, it } from 'vitest';
import { catalogEntries, catalogKeys, compareCatalogs, messageArguments } from '../catalog';

describe('catalogKeys', () => {
  it('flattens nested messages into dotted keys, sorted', () => {
    const catalog = { home: { title: 'Ana sayfa', lead: 'Hoş geldiniz' }, app: 'Hakemli' };
    expect(catalogKeys(catalog)).toEqual(['app', 'home.lead', 'home.title']);
    expect(catalogEntries(catalog)).toContainEqual(['home.title', 'Ana sayfa']);
  });

  it('is empty for an empty catalog', () => {
    expect(catalogKeys({})).toEqual([]);
  });
});

describe('messageArguments', () => {
  it.each([
    ['Merhaba', []],
    ['Merhaba {name}', ['name']],
    ['{done} / {total}', ['done', 'total']],
    ['{count, number}', ['count']],
    ['{count, plural, =0 {Görev yok} other {# görev}}', ['count']],
    ['{count, plural, other {# görev, {owner} için}}', ['count', 'owner']],
    ['{role, select, owner {Sahip} other {Üye}} {name}', ['name', 'role']],
    ['<b>{name}</b> davet edildi', ['<b>', 'name']],
    ['Satır sonu<br/>burada', ['<br>']],
    ['{ name }', ['name']],
  ])('reads %j', (message, expected) => {
    expect(messageArguments(message)).toEqual(expected);
  });

  it('does not take quoted braces or Turkish apostrophes for arguments', () => {
    expect(messageArguments("Örnek: '{name}' yazın")).toEqual([]);
    expect(messageArguments("Hakemli'ye {name} katıldı")).toEqual(['name']);
    expect(messageArguments("Ali''nin {count} görevi")).toEqual(['count']);
  });

  it('names an argument once however often it appears', () => {
    expect(messageArguments('{name} ve yine {name}')).toEqual(['name']);
  });

  it('survives unbalanced braces', () => {
    expect(messageArguments('}} {name')).toEqual(['name']);
    expect(messageArguments('{')).toEqual([]);
  });
});

describe('compareCatalogs', () => {
  const tr = { home: { title: 'Ana sayfa', tasks: '{count, plural, =0 {Görev yok} other {# görev}}' } };

  it('finds nothing when the catalogs agree', () => {
    const en = { home: { title: 'Home', tasks: '{count, plural, =0 {No tasks} one {# task} other {# tasks}}' } };
    expect(compareCatalogs({ tr, en })).toEqual([]);
  });

  it('names a key the other language lacks', () => {
    expect(compareCatalogs({ tr, en: { home: { title: 'Home' } } })).toEqual(['en: "home.tasks" is missing']);
  });

  it('names a key the reference language lacks', () => {
    const en = { home: { title: 'Home', tasks: '{count} tasks', extra: 'More' } };
    expect(compareCatalogs({ tr, en })).toEqual(['tr: "home.extra" is missing']);
  });

  it('names an empty text in either language', () => {
    expect(compareCatalogs({ tr: { a: ' ' }, en: { a: 'A' } })).toEqual(['tr: "a" is empty']);
    expect(compareCatalogs({ tr: { a: 'A' }, en: { a: '' } })).toEqual(['en: "a" is empty']);
  });

  it('names a message whose arguments differ between languages', () => {
    const en = { home: { title: 'Home', tasks: '{total} tasks' } };
    expect(compareCatalogs({ tr, en })).toEqual(['"home.tasks" takes different arguments: tr (count), en (total)']);
  });

  it('treats a group in one language and a text in the other as different keys', () => {
    expect(compareCatalogs({ tr: { a: { b: 'B' } }, en: { a: 'A' } })).toEqual(['en: "a.b" is missing', 'tr: "a" is missing']);
  });

  it('checks every catalog against the first', () => {
    const problems = compareCatalogs({ tr: { a: 'A' }, en: {}, de: { a: 'A', b: 'B' } });
    expect(problems).toEqual(['en: "a" is missing', 'tr: "b" is missing']);
  });

  it('has nothing to say about no catalogs or one', () => {
    expect(compareCatalogs({})).toEqual([]);
    expect(compareCatalogs({ tr })).toEqual([]);
  });
});
