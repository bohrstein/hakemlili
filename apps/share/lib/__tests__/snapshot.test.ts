import { insightRows, parseSnapshot, snapshotQuestion, type ResultsSnapshot } from '@hakemli/core';
import { presetForm } from '@hakemli/core';
import { describe, expect, it } from 'vitest';
import { snapshotHtml } from '../snapshot';

const STUDY = '7f3c2a10-0000-4000-8000-000000000001';
const binary = presetForm('binary', { locale: 'tr' }).questions[0];
const abTie = presetForm('ab_tie', { locale: 'tr', layout: 'pair' }).questions[0];
const rating = presetForm('rating', { locale: 'tr' }).questions[0];

function snapshot(overrides: Partial<ResultsSnapshot> = {}): ResultsSnapshot {
  return {
    version: 1,
    study: { id: STUDY, name: 'Kasım <değerlendirmesi>', layout: 'single' },
    view: { by: 'field:family', filters: {} },
    dimensions: { 'field:family': 'Aile' },
    frozenAt: '2026-11-15T12:00:00.000Z',
    questions: [
      snapshotQuestion(binary as never, 'single', {
        overall: [{ group: {}, n: 40, counts: { good: 30, bad: 10 } }],
        breakdown: [
          { group: { 'field:family': 'ugc' }, n: 30, counts: { good: 27, bad: 3 } },
          { group: { 'field:family': null }, n: 10, counts: { good: 3, bad: 7 } },
        ],
        spread: null,
      }),
      snapshotQuestion(rating as never, 'single', { overall: [{ group: {}, n: 6, mean: 4, sd: 1 }], breakdown: [], spread: [{ group: {}, n: 6, counts: { '3': 3, '5': 3 } }] }),
    ],
    ...overrides,
  };
}

describe('snapshotHtml', () => {
  it('reads a breakdown against the whole: its row first, the difference in points, a small group tagged by its number', () => {
    const html = snapshotHtml(snapshot(), 'tr');
    expect(html).toContain('<th>Genele göre fark (puan)</th>');
    expect(html).toMatch(/<tr class="whole"><td>Tümü<\/td><td class="right num">40<\/td><td class="right num">%75,0<\/td>/);
    // The group of ten answers: its value carries the tag, its count stays a number.
    expect(html).toMatch(/<td class="right num">10<\/td><td class="right num">%30,0 <span class="tag">az veri<\/span><\/td>/);
  });

  it('puts each question\'s result in a line on top, linked to its card, only with two questions or more', () => {
    const html = snapshotHtml(snapshot(), 'tr');
    expect(html).toContain('<ol class="findings">');
    expect(html).toContain('<a href="#q1"><span class="num">%75,0</span>');
    expect(html).toContain('<section id="q2">');
    const one = snapshotHtml(snapshot({ questions: snapshot().questions.slice(0, 1) }), 'tr');
    expect(one).not.toContain('class="findings"');
  });

  it('draws each question from the frozen counts: headline, split bar, breakdown against the whole', () => {
    const html = snapshotHtml(snapshot(), 'tr');
    expect(html).toContain('%75,0');
    expect(html).toContain('40 cevap');
    expect(html).toContain('width:75.000%');
    expect(html).toContain('Gruplama: Aile');
    // ugc: 90% good, 15 points above the whole; the empty group 45 points below, in red.
    expect(html).toContain('%90,0');
    expect(html).toContain('+15,0');
    expect(html).toContain('-45,0');
    expect(html).toContain('boş');
    // A scale: its mean out of 5 and the spread under it; six responses only point a direction.
    expect(html).toContain('4,00');
    expect(html).toContain('ortalama, 5 üzerinden');
    expect(html).toContain('>az veri</span>');
    expect(html).toContain('15 Kasım 2026');
  });

  it('names a breakdown by the people\'s bands and their values in words, a province by its name (D-046)', () => {
    const bySegment = snapshot({
      view: { by: 'segment:gender', filters: { 'segment:city': ['35'], 'segment:participant': ['reviewer'] } },
      dimensions: {},
      questions: [
        snapshotQuestion(binary as never, 'single', {
          overall: [{ group: {}, n: 12, counts: { good: 8, bad: 4 } }],
          breakdown: [{ group: { 'segment:gender': 'female' }, n: 7, counts: { good: 5, bad: 2 } }, { group: { 'segment:gender': 'male' }, n: 5, counts: { good: 3, bad: 2 } }],
          spread: null,
        }),
      ],
    });
    const tr = snapshotHtml(bySegment, 'tr');
    expect(tr).toContain('Gruplama: Cinsiyet');
    expect(tr).toContain('Kadın');
    expect(tr).toContain('Erkek');
    expect(tr).toContain('İl: İzmir');
    expect(tr).toContain('Katılımcı: Hakem');
    expect(tr).not.toContain('female');
    expect(snapshotHtml(bySegment, 'en')).toContain('Woman');
  });

  it('runs nothing and escapes every word that came from the study', () => {
    const html = snapshotHtml(snapshot(), 'tr');
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('Kasım &lt;değerlendirmesi&gt;');
    expect(html).not.toContain('<değerlendirmesi>');
  });

  it('draws the same page every time from the same snapshot, a pair\'s ranking interval included', () => {
    const pairs = snapshot({
      study: { id: STUDY, name: 'A/B', layout: 'pair' },
      view: { by: null, filters: {} },
      questions: [
        snapshotQuestion(abTie as never, 'pair', {
          overall: [{ group: {}, n: 30, pairs: [{ a: 'model-a', b: 'model-b', a_wins: 9, b_wins: 6, ties: 3, both_bad: 0 }, { a: 'model-a', b: 'model-c', a_wins: 4, b_wins: 2, ties: 0, both_bad: 0 }, { a: 'model-b', b: 'model-c', a_wins: 3, b_wins: 3, ties: 0, both_bad: 0 }] }],
          breakdown: null,
          spread: null,
        }),
      ],
    });
    const first = snapshotHtml(pairs, 'en');
    expect(snapshotHtml(pairs, 'en')).toBe(first);
    expect(first).toContain('Ranking (Bradley-Terry)');
    // The interval is the live page's: the same rows and the same seed.
    const [row] = insightRows('win_rate', pairs.questions[0]?.overall ? [pairs.questions[0].overall] : [], { seed: `${STUDY}:better` });
    const leader = row?.ranking?.[0];
    expect(first).toContain(`${(Math.round((leader?.low ?? 0) * 1000) / 10).toFixed(1)}%`);
  });

  it('says a question had no answers', () => {
    const html = snapshotHtml(snapshot({ questions: [snapshotQuestion(binary as never, 'single', { overall: [], breakdown: null, spread: null })] }), 'en');
    expect(html).toContain('No answers to this question.');
  });
});

describe('a frozen slider', () => {
  it('shows its mean out of 100 and its spread in tens, each bar named by its range', () => {
    const slider = presetForm('slider', { locale: 'en' }).questions[0];
    const frozen = snapshot({
      questions: [snapshotQuestion(slider as never, 'single', { overall: [{ group: {}, n: 6, mean: 62.5, sd: 20, median: 60 }], breakdown: null, spread: [{ group: {}, n: 6, counts: { '50': 3, '90': 3 } }] })],
    });
    // What was frozen is read back as it was written, the slider's type and its median included.
    expect(parseSnapshot(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
    const html = snapshotHtml(frozen, 'en');
    expect(html).toContain('62.50');
    expect(html).toContain('50–59');
    expect(html).toContain('90–100');
    // Ten bars, not a hundred and one.
    expect(html.match(/class="track"/g)).toHaveLength(10);
  });
});

describe('a frozen ranking and best-worst', () => {
  const set = (questions: ResultsSnapshot['questions']) => snapshot({ study: { id: STUDY, name: 'Üç model', layout: 'set' }, view: { by: null, filters: {} }, dimensions: {}, questions });

  it('shows a ranking as each variant\'s mean place, how often it was first, and its share of the duels', () => {
    const order = presetForm('ranking', { locale: 'tr', size: 3 }).questions[0];
    // Eight rankings: m1 first six times and second twice.
    const frozen = set([
      snapshotQuestion(order as never, 'set', {
        overall: [{ group: {}, n: 8, items: { m1: { '1': 6, '2': 2 }, m2: { '1': 2, '2': 4, '3': 2 }, m3: { '2': 2, '3': 6 } } }],
        breakdown: null,
        spread: [{ group: {}, n: 8, pairs: [{ a: 'm1', b: 'm2', a_wins: 6, b_wins: 2, ties: 0, both_bad: 0 }, { a: 'm1', b: 'm3', a_wins: 8, b_wins: 0, ties: 0, both_bad: 0 }, { a: 'm2', b: 'm3', a_wins: 6, b_wins: 2, ties: 0, both_bad: 0 }] }],
      }),
    ]);
    expect(parseSnapshot(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
    const html = snapshotHtml(frozen, 'tr');
    expect(html).toContain('m1 · ortalama sıra');
    expect(html).toContain('>1,25<');
    // A mean place's interval is in places, not in points: m1's runs from 1 (it cannot be better) to 1,57.
    expect(html).toContain('±0,29 hata payı · 8 sıralama');
    const rows = [...html.matchAll(/<tr><td><span class="key">(\d)<\/span> <span class="num">([^<]+)<\/span><\/td><td class="right num">([\d,]+)[^<]*(?:<span class="dim">[^<]*<\/span>)?<\/td><td class="right num">([^<]+)<\/td><td class="right num">([^<]+)<\/td>/g)].map((m) => m.slice(1, 6));
    // m1 won 7 of its 8 duels, m2 4 of 8, m3 1 of 8.
    expect(rows).toEqual([
      ['1', 'm1', '1,25', '%75,0', '%87,5'],
      ['2', 'm2', '2,00', '%25,0', '%50,0'],
      ['3', 'm3', '2,75', '%0,0', '%12,5'],
    ]);
  });

  it('counts a place further down a ranking as worse: a group that ranks the leader lower is in red', () => {
    const order = presetForm('ranking', { locale: 'tr', size: 3 }).questions[0];
    const places = (first: number, last: number) => ({ m1: { '1': first, '3': last }, m2: { '2': first + last }, m3: { '1': last, '3': first } });
    const frozen = set([
      snapshotQuestion(order as never, 'set', {
        overall: [{ group: {}, n: 16, items: places(12, 4) }],
        breakdown: [
          { group: { 'field:family': 'ugc' }, n: 8, items: places(8, 0) },
          { group: { 'field:family': 'product' }, n: 8, items: places(4, 4) },
        ],
        spread: null,
      }),
    ]);
    const html = snapshotHtml({ ...frozen, view: { by: 'field:family', filters: {} }, dimensions: { 'field:family': 'Aile' } }, 'tr');
    // m1's mean place is 1,50 overall: 1,00 in ugc (half a place better, green), 2,00 in product (half a place worse, red).
    expect(html).toMatch(/<span class="num good">-0,5<\/span><i class="bg-good"/);
    expect(html).toMatch(/<i class="bg-bad"[^>]*><\/i><span class="num bad">\+0,5<\/span>/);
    // With no duels frozen beside it, that column has nothing to say.
    expect(html).toContain('<td class="right num">–</td>');
  });

  it('shows a best-worst as each variant\'s score, under the names the study gave the two ends', () => {
    const ends = { ...presetForm('best_worst', { locale: 'tr', size: 3 }).questions[0], bestLabel: 'En gerçekçi', worstLabel: 'En <yapay>' };
    const frozen = set([snapshotQuestion(ends as never, 'set', { overall: [{ group: {}, n: 8, items: { m1: { best: 6, worst: 1 }, m2: { best: 2, worst: 2 }, m3: { worst: 5 } } }], breakdown: [{ group: { 'field:family': 'ugc' }, n: 5, items: { m1: { best: 5 }, m3: { worst: 5 } } }], spread: null })]);
    const html = snapshotHtml({ ...frozen, view: { by: 'field:family', filters: {} }, dimensions: { 'field:family': 'Aile' } }, 'tr');
    expect(html).toContain('m1 · en iyi–en kötü puanı');
    expect(html).toContain('>+0,63<');
    expect(html).toContain('En gerçekçi');
    expect(html).toContain('En &lt;yapay&gt;');
    expect(html).not.toContain('<yapay>');
    const rows = [...html.matchAll(/<tr><td><span class="key">(\d)<\/span> <span class="num">([^<]+)<\/span><\/td><td class="right num">([^< ]+)[^<]*(?:<span class="dim">[^<]*<\/span>)?<\/td><td class="right num">([^<]+)<\/td><td class="right num">([^<]+)<\/td>/g)].map((m) => m.slice(1, 6));
    expect(rows).toEqual([
      ['1', 'm1', '+0,63', '%75,0', '%12,5'],
      ['2', 'm2', '0,00', '%25,0', '%25,0'],
      ['3', 'm3', '-0,63', '%0,0', '%62,5'],
    ]);
    // The interval's ends are signed, so they stand apart, not around a dash; m1's is kept inside +1.
    expect(html).toMatch(/\+0,63 <span class="dim">\+0,\d\d … \+1,00<\/span>/);
    // In the ugc group m1 was the best every time: +1,00, 0,38 above the whole.
    expect(html).toContain('+1,00');
    expect(html).toContain('+0,38');
  });

  it('shows no interval where every answer was the same, and reads a variant\'s name as a name', () => {
    const ends = presetForm('best_worst', { locale: 'tr', size: 3 }).questions[0];
    // A variant may be called anything, `best` too: it is still the variant, not the end of that name.
    const html = snapshotHtml(set([snapshotQuestion(ends as never, 'set', { overall: [{ group: {}, n: 5, items: { best: { best: 5 }, other: { worst: 5 } } }], breakdown: null, spread: null })]), 'tr');
    expect(html).toContain('best · en iyi–en kötü puanı');
    expect(html).not.toContain('En iyi · en iyi–en kötü puanı');
    expect(html).toContain('>+1,00<');
    expect(html).not.toContain(' … ');
  });
});

describe('a frozen score per item', () => {
  const set = (questions: ResultsSnapshot['questions']) => snapshot({ study: { id: STUDY, name: 'Ses', layout: 'set' }, view: { by: null, filters: {} }, dimensions: {}, questions });
  const scores = presetForm('multi_ref', { locale: 'tr', size: 3 }).questions[0];
  const counts = {
    group: {},
    n: 6,
    scores: { orig: { n: 6, mean: 96.25, sd: 4.79, median: 97.5 }, m1: { n: 6, mean: 62.5, sd: 9.57, median: 62.5 }, m2: { n: 6, mean: 40, sd: 0, median: 40 } },
    reference: 'orig',
    against: { m1: { n: 6, mean: -33.75, sd: 8.54 }, m2: { n: 6, mean: -56.25, sd: 4.79 } },
    reference_high: 3,
  };

  it('shows each variant\'s mean score, its median and its gap to the hidden reference, headed by the best that is not the reference', () => {
    const frozen = set([snapshotQuestion(scores as never, 'set', { overall: [counts], breakdown: null, spread: null })]);
    expect(parseSnapshot(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen);
    const html = snapshotHtml(frozen, 'tr');
    expect(html).toContain('m1 · ortalama puan');
    expect(html).toContain('>62,50<');
    const rows = [...html.matchAll(/<tr><td><span class="key">(\d)<\/span> <span class="num">([^<]+)<\/span>(?: <span class="small">([^<]+)<\/span>)?<\/td><td class="right num">([\d,]+)[^<]*(?:<span class="dim">[^<]*<\/span>)?<\/td><td class="right num">([^<]+)<\/td><td class="right num">([^< ]+)/g)].map((m) => m.slice(1, 7));
    expect(rows).toEqual([
      ['1', 'orig', 'gizli referans', '96,3', '97,5', '–'],
      ['2', 'm1', undefined, '62,5', '62,5', '-33,8'],
      ['3', 'm2', undefined, '40,0', '40', '-56,3'],
    ]);
    // m2's scores were all the same: no interval beside its mean.
    expect(html).toMatch(/>40,0<\/td>/);
    expect(html).toContain('Gizli referansa 6 cevabın 3 tanesinde 90 ve üstü verildi (%50,0).');
  });

  it('has no column against a reference when the study hid none', () => {
    const plain = { ...counts, reference: null, against: {}, reference_high: null };
    const html = snapshotHtml(set([snapshotQuestion(scores as never, 'set', { overall: [plain], breakdown: null, spread: null })]), 'tr');
    expect(html).not.toContain('Referansa göre fark');
    expect(html).not.toContain('gizli referans');
    expect(html).toContain('orig · ortalama puan');
  });
});

describe('a frozen page\'s honesty', () => {
  const tags = presetForm('tags', { locale: 'tr' }).questions[0];

  it('says a pair\'s lead is not a significant difference while the leader\'s interval holds a half', () => {
    const close = snapshot({ study: { id: STUDY, name: 'A/B', layout: 'pair' }, view: { by: null, filters: {} }, dimensions: {}, questions: [snapshotQuestion(abTie as never, 'pair', { overall: [{ group: {}, n: 20, pairs: [{ a: 'm1', b: 'm2', a_wins: 11, b_wins: 9, ties: 0, both_bad: 0 }] }], breakdown: null, spread: null })] });
    expect(snapshotHtml(close, 'tr')).toContain('belirgin fark yok');
    const clear = snapshot({ study: { id: STUDY, name: 'A/B', layout: 'pair' }, view: { by: null, filters: {} }, dimensions: {}, questions: [snapshotQuestion(abTie as never, 'pair', { overall: [{ group: {}, n: 100, pairs: [{ a: 'm1', b: 'm2', a_wins: 70, b_wins: 30, ties: 0, both_bad: 0 }] }], breakdown: null, spread: null })] });
    expect(snapshotHtml(clear, 'tr')).not.toContain('belirgin fark yok');
  });

  it('shows no number from fewer than five answers, in the headline or a group', () => {
    const few = snapshot({
      questions: [
        snapshotQuestion(binary as never, 'single', {
          overall: [{ group: {}, n: 3, counts: { good: 3 } }],
          breakdown: [{ group: { 'field:family': 'ugc' }, n: 2, counts: { good: 2 } }],
          spread: null,
        }),
      ],
    });
    const html = snapshotHtml(few, 'tr');
    expect(html).toContain('<span class="numeral dim">–</span>');
    expect(html).toContain('çok az cevap');
    expect(html).not.toContain('%100,0');
    // Not "directional" as well, in the headline or the group: too few is said once. (The footer explains the word.)
    expect(html).not.toContain('>az veri</span>');
    // The group of two has no difference bar, only the words.
    expect(html).toContain('<td><span class="small">çok az cevap</span></td>');
    expect(html).not.toContain('class="diff"');
  });

  it('says how much the reviewers agreed, its level only from ten tasks', () => {
    const agreement = (units: number) => ({ group: {}, n: units * 2, units, coincidences: [{ a: 'good', b: 'good', weight: units }, { a: 'bad', b: 'bad', weight: units - 1 }, { a: 'good', b: 'bad', weight: 0.5 }, { a: 'bad', b: 'good', weight: 0.5 }] });
    const page = (units: number) => snapshotHtml(snapshot({ questions: [snapshotQuestion(binary as never, 'single', { overall: [{ group: {}, n: 40, counts: { good: 30, bad: 10 } }], breakdown: null, spread: null, agreement: [agreement(units)] })] }), 'tr');
    expect(page(12)).toMatch(/Hakemler arası uyum:<\/b> α 0,\d\d · yüksek · birden çok cevabı olan 12 görev/);
    expect(page(4)).toContain('ölçmek için en az 10 görev gerekir');
    // A frozen study answered once a task has no agreement to say, whether or not its counts were asked for.
    expect(snapshotHtml(snapshot(), 'tr')).not.toContain('Hakemler arası uyum');
    const once = snapshot({ questions: [snapshotQuestion(binary as never, 'single', { overall: [{ group: {}, n: 40, counts: { good: 30, bad: 10 } }], breakdown: null, spread: null, agreement: [{ group: {}, n: 0, units: 0, coincidences: [] }] })] });
    expect(snapshotHtml(once, 'tr')).not.toContain('Hakemler arası uyum');
  });

  it('lists a multi\'s labels picked together under their labels', () => {
    const labels = { ...tags, options: [{ key: 'blur', label: 'Bulanık' }, { key: 'noise', label: 'Gürültü' }] };
    const html = snapshotHtml(snapshot({ questions: [snapshotQuestion(labels as never, 'single', { overall: [{ group: {}, n: 10, counts: { blur: 6, noise: 5 } }], breakdown: null, spread: null, together: [{ group: {}, n: 10, together: [{ a: 'blur', b: 'noise', n: 4 }] }] })] }), 'tr');
    expect(html).toContain('Birlikte seçilenler');
    expect(html).toContain('Bulanık + Gürültü');
    expect(html).toContain('4 · %40,0');
  });
});
