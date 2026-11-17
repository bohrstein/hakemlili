import { insightRows, presetForm, wilson } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { answerIn, answerText, entriesToCsv, narrowTo, readView, rowsToCsv, rowsToJson, viewSearch } from '../results';

const params = (search: string) => new URLSearchParams(search);

describe('the view in the address', () => {
  it('reads a breakdown and filters, and writes them back the same', () => {
    const view = readView(params('?by=field:family&filters=%7B%22variant%22%3A%5B%22model-a%22%5D%7D'));
    expect(view).toEqual({ by: 'field:family', filters: { variant: ['model-a'] } });
    expect(readView(params(viewSearch(view)))).toEqual(view);
    expect(viewSearch({ by: null, filters: {} })).toBe('');
  });

  it('leaves out whatever is malformed instead of failing', () => {
    expect(readView(params('?by=case&filters=nope'))).toEqual({ by: null, filters: {} });
    expect(readView(params('?filters=%7B%22bad+key%22%3A%5B1%5D%2C%22import%22%3A%5B%7B%7D%5D%2C%22reviewer%22%3A%5B%5D%7D'))).toEqual({ by: null, filters: {} });
  });

  it('narrows to a group by adding its values as filters', () => {
    expect(narrowTo({ by: 'field:family', filters: { variant: ['model-a'] } }, { 'field:family': 'ugc' })).toEqual({ by: 'field:family', filters: { variant: ['model-a'], 'field:family': ['ugc'] } });
  });
});

describe('the answers behind a bar', () => {
  it('finds the answers behind a bar: the chosen side\'s variant, the draws, an option, a label', () => {
    const entry = (value: unknown, variants: string[] = []) => ({ task: 't', response: 'r', items: [], variants, outputs: [], value, reviewer: null });
    expect(answerIn('win_rate', 'model-a', entry('a', ['model-a', 'model-b']))).toBe(true);
    expect(answerIn('win_rate', 'model-a', entry('b', ['model-b', 'model-a']))).toBe(true);
    expect(answerIn('win_rate', 'model-a', entry('a', ['model-b', 'model-a']))).toBe(false);
    expect(answerIn('win_rate', 'draw', entry('both_bad', ['model-a', 'model-b']))).toBe(true);
    expect(answerIn('win_rate', 'draw', entry('a', ['model-a', 'model-b']))).toBe(false);
    expect(answerIn('share', 'good', entry('good'))).toBe(true);
    expect(answerIn('distribution', '4', entry(4))).toBe(true);
    // A slider's bar holds the ten it names: 55 is under '50', 100 under '90'.
    expect(answerIn('distribution', '50', entry(55), 'slider')).toBe(true);
    expect(answerIn('distribution', '90', entry(100), 'slider')).toBe(true);
    expect(answerIn('distribution', '50', entry(60), 'slider')).toBe(false);
    expect(answerIn('distribution', '50', entry(50), 'scale')).toBe(true);
    expect(answerIn('distribution', '50', entry('55'), 'slider')).toBe(false);
    // A set's pick is a slot; its bar is the variant in that slot.
    const set = entry('b', ['m2', 'm3', 'm1']);
    expect(answerIn('share', 'm3', set, 'choice', 'set')).toBe(true);
    expect(answerIn('share', 'm2', set, 'choice', 'set')).toBe(false);
    expect(answerIn('share', 'b', set, 'choice', 'set')).toBe(false);
    // Any other choice is found by its option, in a set too.
    expect(answerIn('share', 'sharp', entry('sharp', ['m2', 'm3', 'm1']), 'choice', 'set')).toBe(true);
    expect(answerIn('share', 'm3', set, 'choice', 'pair')).toBe(false);
    expect(answerIn('frequency', 'blur', entry(['noise', 'blur']))).toBe(true);
    expect(answerIn('frequency', 'blur', entry(['noise']))).toBe(false);
    expect(answerIn('share', 'good', entry(null))).toBe(false);
  });

  it('finds the rankings that put a variant first, and the best-worsts that named it the best or the worst', () => {
    const entry = (value: unknown) => ({ task: 't', response: 'r', items: [], variants: ['m2', 'm3', 'm1'], outputs: [], value, reviewer: null });
    // Slot c holds m1: it is first here, m2 second, m3 last.
    const ranking = entry(['c', 'a', 'b']);
    expect(answerIn('rank', 'm1', ranking, 'rank', 'set')).toBe(true);
    expect(answerIn('rank', 'm2', ranking, 'rank', 'set')).toBe(false);
    expect(answerIn('rank', 'c', ranking, 'rank', 'set')).toBe(false);
    // The best is slot b's m3, the worst slot a's m2.
    const ends = entry(['b', 'a']);
    expect(answerIn('best_worst', 'best:m3', ends, 'best_worst', 'set')).toBe(true);
    expect(answerIn('best_worst', 'worst:m2', ends, 'best_worst', 'set')).toBe(true);
    expect(answerIn('best_worst', 'best:m2', ends, 'best_worst', 'set')).toBe(false);
    expect(answerIn('best_worst', 'worst:m3', ends, 'best_worst', 'set')).toBe(false);
    expect(answerIn('best_worst', 'worst:m1', ends, 'best_worst', 'set')).toBe(false);
    // A variant's own name may hold a colon.
    expect(answerIn('best_worst', 'best:v:2', { ...ends, variants: ['a', 'v:2', 'c'] }, 'best_worst', 'set')).toBe(true);
  });

});

describe('the exports', () => {
  it('write the rows on screen, so the totals agree', () => {
    const rows = insightRows('share', [
      { group: { 'field:family': 'product' }, n: 3, counts: { good: 1, bad: 2 } },
      { group: { 'field:family': 'ugc, "x"' }, n: 5, counts: { good: 5 } },
    ]);
    const csv = rowsToCsv(rows, ['field:family']);
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('field:family,n,bad,bad_low,bad_high,good,good_low,good_high');
    // A key the group never got is 0, with core's interval for 0 of n.
    const none = wilson(0, 5);
    const all = wilson(5, 5);
    expect(lines[2]).toBe(`"ugc, ""x""",5,0,${none?.low},${none?.high},1,${all?.low},${all?.high}`);
    // The n column adds up to what the screen shows.
    const total = lines.slice(1).reduce((sum, line) => sum + Number(line.match(/,(\d+),/)?.[1]), 0);
    expect(total).toBe(rows.reduce((sum, row) => sum + row.n, 0));
    const json = JSON.parse(rowsToJson({ study: 's', question: 'verdict', measure: 'share', by: 'field:family', filters: {} }, rows)) as { rows: { n: number }[] };
    expect(json.rows.reduce((sum, row) => sum + row.n, 0)).toBe(8);
  });

  it('write a list one answer per line, with its group', () => {
    const entry = { task: 't-1', response: 'r-1', items: ['p-1', 'p-2'], variants: ['model-a', null], outputs: [], value: 'çok "iyi", net', reviewer: 'ayse@example.com' };
    const rows = insightRows('list', [
      { group: { reviewer: 'ayse@example.com' }, n: 2, entries: [entry, { ...entry, response: 'r-2', value: ['a', 'b'] }] },
      { group: { reviewer: 'mehmet@example.com' }, n: 0, entries: [] },
    ]);
    const lines = entriesToCsv(rows, ['reviewer']).trim().split('\n');
    expect(lines).toEqual([
      'reviewer,task,response,items,variants,value,reviewer',
      'ayse@example.com,t-1,r-1,p-1 p-2,model-a ,"çok ""iyi"", net",ayse@example.com',
      'ayse@example.com,t-1,r-2,p-1 p-2,model-a ,"[""a"",""b""]",ayse@example.com',
    ]);
    expect(lines.length - 1).toBe(rows.reduce((sum, row) => sum + row.n, 0));
  });

  it('write a mean with its interval', () => {
    const rows = insightRows('mean', [{ group: {}, n: 4, mean: 3.5, sd: 1 }]);
    const [header, line] = rowsToCsv(rows, []).trim().split('\n');
    expect(header).toBe('n,value,low,high');
    expect(line?.startsWith('4,3.5,')).toBe(true);
  });
});

describe('an answer as a person reads it', () => {
  const variants = ['m2', 'm3', 'm1'];

  it('names a set\'s items by their variants: a slot\'s letter and its place mean nothing to the reader', () => {
    const [order] = presetForm('ranking', { locale: 'tr', size: 3 }).questions;
    const [ends] = presetForm('best_worst', { locale: 'tr', size: 3 }).questions;
    const [best] = presetForm('best_of_n', { locale: 'tr', size: 3 }).questions;
    expect(answerText(order as never, ['c', 'a', 'b'], variants)).toBe('m1 › m2 › m3');
    expect(answerText(ends as never, ['b', 'a'], variants)).toBe('En iyi: m3 · En kötü: m2');
    expect(answerText(best as never, 'c', variants)).toBe('m1');
    // A score per item: each item's score under its variant, in slot order.
    const [scores] = presetForm('multi_ref', { locale: 'tr', size: 3 }).questions;
    expect(answerText(scores as never, { c: 0, a: 80, b: 100 }, variants)).toBe('m2 80 · m3 100 · m1 0');
    // Without the task's variants the slots are all there is to show.
    expect(answerText(order as never, ['c', 'a', 'b'])).toBe('c › a › b');
    expect(answerText(best as never, 'c')).toBe('3');
    // A set's choice about something else keeps its own words.
    const sharp = { key: 'look', label: 'Görünüm', type: 'choice', required: true, options: [{ key: 'sharp', label: 'Keskin' }, { key: 'soft', label: 'Yumuşak' }] };
    expect(answerText(sharp as never, 'sharp', variants)).toBe('Keskin');
  });

  it('reads every other answer as before: an option\'s label, a list of labels, a number, a text, nothing', () => {
    const [verdict] = presetForm('binary', { locale: 'tr' }).questions;
    const [better] = presetForm('ab_tie', { locale: 'tr' }).questions;
    const [tags] = presetForm('tags', { locale: 'tr' }).questions;
    const good = verdict?.type === 'choice' ? verdict.options[0] : undefined;
    expect(answerText(verdict as never, good?.key, ['m1'])).toBe(good?.label);
    // A pair's choice keeps its own words: A is the item in slot a.
    expect(answerText(better as never, 'tie', ['m1', 'm2'])).toBe('Eşit');
    expect(answerText(tags as never, ['bulanık', 'ses'])).toBe('bulanık, ses');
    expect(answerText(verdict as never, 4)).toBe('4');
    expect(answerText(verdict as never, null)).toBe('');
  });
});
