import { createFormatter, createTranslator } from 'next-intl';
import { AGREEMENT_MIN_UNITS, PRODUCT_NAME, agreementLevel, agreementMetric, compare, directional, endsLines, headline, insightRows, isPlainMeasure, notEnough, picksSetItems, rankLines, scoreLines, segments, significance, togetherLines, spreadKeys, spreadName, type InsightMeasure, type InsightRow, type Locale, type Question, type ResultsSnapshot, type SnapshotQuestion, provinceName, segmentOf } from '@hakemli/core';
import { logoSvg } from '@hakemli/ui/logo';
import { COLORS, type ColorToken } from '@hakemli/ui/tokens';
import en from '../messages/en.json';
import tr from '../messages/tr.json';

/**
 * A frozen results view as a page (docs/product/insights.md, "Frozen snapshot"): one card per question with its headline,
 * split bar or bars and breakdown table, drawn from the frozen counts with core's rows and summary functions, the same as
 * the console's results page (`apps/web/components/results`). Plain HTML and CSS, no script: the page's policy runs none.
 */
const CATALOGS = { tr, en } as const;
const TONES: ColorToken[] = ['canvas', 'surface', 'fill', 'line', 'line-strong', 'ink', 'muted', 'dim', 'mark', 'on-mark', 'brand', 'on-brand', 'data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6', 'on-data', 'good', 'bad'];
const SQUARES = ['data-1', 'data-2', 'data-3', 'data-4', 'data-5', 'data-6'] as const;
const palette = (theme: 'light' | 'dark') => TONES.map((token) => `--${token}:${COLORS[token][theme]}`).join(';');

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Words = ReturnType<typeof createTranslator<(typeof CATALOGS)['tr'], 'snapshot'>>;
type Format = ReturnType<typeof createFormatter>;

const STYLE = `
:root{color-scheme:light dark;${palette('light')}}
@media (prefers-color-scheme:dark){:root{${palette('dark')}}}
*{box-sizing:border-box}
body{margin:0;background:var(--canvas);color:var(--ink);font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:64rem;margin:0 auto;padding:40px 16px 56px;display:flex;flex-direction:column;gap:24px}
header{display:flex;flex-direction:column;gap:6px}
.brand{margin:0 0 6px;line-height:0}
h1{margin:0;font:400 clamp(32px,5vw,48px)/1.05 "Newsreader",Georgia,"Times New Roman",serif;letter-spacing:-.015em}
.meta{margin:0;color:var(--muted);font-size:14px}
section{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:24px;display:flex;flex-direction:column;gap:20px}
.q{display:flex;gap:8px;align-items:baseline;color:var(--muted);font-size:13px}
.key{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--dim)}
h2{margin:2px 0 0;font:400 22px/1.25 "Newsreader",Georgia,"Times New Roman",serif}
.figure{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px 20px}
.numeral{font-size:clamp(48px,9vw,76px);font-weight:500;line-height:.95;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.what{display:flex;flex-direction:column;gap:4px;padding-bottom:6px}
.what b{font-size:22px;font-weight:600}
.detail{color:var(--muted);font-size:14px;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center}
.tag{background:var(--fill);padding:1px 6px;font-size:12px;font-weight:500;color:var(--ink);white-space:nowrap;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
.title{display:flex;gap:10px;align-items:baseline}.title i{flex:none;width:12px;height:12px;display:inline-block}
.block{display:flex;flex-direction:column;gap:10px;padding-top:16px;border-top:1px solid var(--line)}
.findings{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border-top:1px solid var(--line)}
.findings li{border-bottom:1px solid var(--line)}
.findings a{display:grid;grid-template-columns:7rem minmax(0,1fr);gap:4px 16px;align-items:baseline;padding:10px 0;color:inherit;text-decoration:none}
.findings a:hover b{text-decoration:underline}.findings .num{font-size:20px;font-family:inherit;font-weight:500}
.findings span:last-child{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:baseline}
tr.whole td{background:var(--fill);font-weight:600}
.split{display:flex;height:44px;gap:1px;overflow:hidden}
.split div{display:flex;align-items:center;padding:0 12px;font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden}
.ink{background:var(--mark);color:var(--on-mark)}.grey{background:var(--data-3);color:var(--on-data)}.outlined{background:var(--surface);color:var(--ink);border:1px solid var(--line-strong)}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;color:var(--muted);font-size:13px}
.legend span{display:flex;align-items:center;gap:6px}.legend i{width:10px;height:10px;display:inline-block}
h3{margin:0;font-size:14px;font-weight:600;color:var(--ink)}
.bars{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.bars li{display:grid;grid-template-columns:minmax(0,12rem) minmax(0,1fr) auto;gap:12px;align-items:center;font-size:14px}
.track{height:12px;background:var(--fill);overflow:hidden}.track span{display:block;height:100%;background:var(--mark)}
.num{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;font-variant-numeric:tabular-nums}
.frame{overflow-x:auto;border:1px solid var(--line);border-radius:8px}
table{width:100%;border-collapse:collapse;font-size:14px}
th{font-weight:500;color:var(--ink);background:var(--fill);font-size:13px;text-align:left;padding:9px 12px;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:10px 12px;border-bottom:1px solid var(--line);white-space:nowrap;font-size:13px}
tr:last-child td{border-bottom:0}
.right{text-align:right}.dim{color:var(--muted)}.small{font-size:12px;color:var(--muted);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
.diff{display:grid;grid-template-columns:1fr 1fr;width:13rem;align-items:center}
.diff>span{display:flex;align-items:center;gap:6px}.diff>span:first-child{justify-content:flex-end}.diff>span:last-child{border-left:1px solid var(--line-strong)}
.diff i{display:block;height:12px}.good{color:var(--good)}.bad{color:var(--bad)}.bg-good{background:var(--good)}.bg-bad{background:var(--bad)}
footer{color:var(--muted);font-size:13px}
`;

/**
 * The words for a segment's value (D-046): a gender, an education, an occupation and a kind of participant from the
 * catalog, a province by its name; an age range is already words. Null for any other dimension.
 */
function segmentValue(t: ReturnType<typeof tools>['t'], dimension: string, value: unknown): string | null {
  const key = segmentOf(dimension);
  if (key === null || value === null || value === undefined) return null;
  const code = String(value);
  if (key === 'city') return provinceName(code) ?? code;
  if (key === 'age') return code;
  // The path is built from a code the database checked; an unknown one shows as itself.
  const path = `segmentValues.${key}.${code}` as Parameters<typeof t>[0];
  return t.has(path) ? t(path) : code;
}

/** The words, numbers and dates of one language. */
function tools(locale: Locale) {
  const t = createTranslator({ locale, messages: CATALOGS[locale], namespace: 'snapshot' });
  const format = createFormatter({ locale, timeZone: 'Europe/Istanbul' });
  return { t, format };
}

export function snapshotHtml(snapshot: ResultsSnapshot, locale: Locale): string {
  const { t, format } = tools(locale);
  const dimensionName = (dimension: string) => {
    const segment = segmentOf(dimension);
    if (segment) return t(`segments.${segment}`);
    return snapshot.dimensions[dimension] ?? (dimension === 'variant' || dimension === 'import' ? t(`dimensions.${dimension}`) : dimension.replace(/^field:/, ''));
  };
  const filters = Object.entries(snapshot.view.filters).map(
    ([dimension, values]) => `${dimensionName(dimension)}: ${(values ?? []).map((value) => (value === null ? t('empty') : (segmentValue(t, dimension, value) ?? String(value)))).join(', ')}`,
  );
  const view = [snapshot.view.by ? t('by', { name: dimensionName(snapshot.view.by) }) : null, filters.length > 0 ? t('filters', { list: filters.join('; ') }) : null].filter(Boolean);
  const built = snapshot.questions.map((question, index) => card(snapshot, question, index + 1, dimensionName, t, format));
  const cards = built.map((one) => one.html).join('\n');
  // With two questions or more, each one's result in a line on top, linked to its card.
  const findings =
    built.length > 1
      ? `<ol class="findings">${built
          .map((one, index) => `<li><a href="#q${index + 1}"><span class="num${one.finding.few ? ' dim' : ''}">${escape(one.finding.figure)}</span><span><b>${escape(one.finding.label)}</b>${one.finding.tags}<span class="dim">${escape(one.finding.title)}</span></span></a></li>`)
          .join('')}</ol>`
      : '';
  return `<!doctype html>
<html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${escape(snapshot.study.name)}</title><style>${STYLE}</style></head>
<body><main>
<header><p class="brand">${logoSvg({ pill: 'var(--brand)', ink: 'var(--on-brand)', label: PRODUCT_NAME, height: 28 })}</p><h1>${escape(snapshot.study.name)}</h1>
<p class="meta">${escape(t('frozen', { date: format.dateTime(new Date(snapshot.frozenAt), { dateStyle: 'long', timeStyle: 'short' }) }))}</p>
${view.length > 0 ? `<p class="meta">${escape(view.join(' · '))}</p>` : ''}</header>
${findings}
${cards}
<footer>${escape(t('footer'))}</footer>
</main></body></html>`;
}

type Finding = { figure: string; label: string; tags: string; title: string; few: boolean };

function card(snapshot: ResultsSnapshot, question: SnapshotQuestion, number: number, dimensionName: (d: string) => string, t: Words, format: Format): { html: string; finding: Finding } {
  const measure = question.measure;
  const seed = `${snapshot.study.id}:${question.key}`;
  const row = question.overall ? insightRows(measure, [question.overall], { seed })[0] : undefined;
  const top = headline(measure, row);
  const percent = (value: number) => format.number(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const decimal = (value: number) => format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // A mean and a mean place are plain numbers, a best-worst score a signed one; everything else is a share.
  const shown = (value: number) =>
    measure === 'best_worst' ? format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 }) : isPlainMeasure(measure) ? decimal(value) : measure === 'list' ? format.number(value) : percent(value);
  const optionName = (key: string | null): string => {
    if (key === null) return '';
    if (key === 'draw') return t('draw');
    // A ranking's and a best-worst's keys are variants too; a best-worst's options are its two ends, not its keys.
    if (measure === 'win_rate' || measure === 'rank' || measure === 'best_worst') return key;
    return question.options.find((option) => option.key === key)?.label ?? key;
  };
  const square = SQUARES[(number - 1) % SQUARES.length];
  const head = `<div><p class="q">${escape(t('question', { number }))}<span class="key">${escape(question.key)}</span></p><h2 class="title"><i style="background:var(--${square})"></i><span>${escape(question.label)}</span></h2></div>`;
  const open = `<section id="q${number}">`;
  if (!row || row.n === 0 || !top) return { html: `${open}${head}<p class="dim">${escape(t('noAnswers'))}</p></section>`, finding: { figure: '–', label: t('noAnswers'), tags: '', title: question.label, few: true } };

  const half = top.low !== undefined && top.high !== undefined ? (top.high - top.low) / 2 : null;
  const halfText = half === null ? '' : isPlainMeasure(measure) ? decimal(half) : format.number(half * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const name = optionName(top.key);
  const label =
    measure === 'win_rate' ? t('measure.win_rate', { variant: name }) : measure === 'rank' || measure === 'best_worst' || measure === 'scores' ? t(`measure.${measure}`, { variant: name }) : measure === 'mean' ? t('measure.mean', { max: question.max ?? 0 }) : measure === 'list' ? t('measure.list') : measure === 'frequency' ? t('measure.frequency', { label: name }) : t('measure.share', { option: name });
  // Fewer than five answers: no number, only that there is not enough to show one.
  const few = measure !== 'list' && notEnough(top.n);
  const detail = measure === 'list' || half === null || few ? '' : t(`detail.${measure === 'distribution' ? 'share' : measure}` as 'detail.share', { half: halfText, n: top.n });
  const tagOf = (text: string, note: string) => `<span class="tag" title="${escape(note)}">${escape(text)}</span>`;
  const tag = few ? tagOf(t('notEnough'), t('notEnoughNote', { n: top.n })) : directional(top.n) ? tagOf(t('directional'), t('directionalNote', { n: top.n })) : '';
  const chance = !few && significance(measure, top) === 'not_significant' ? tagOf(t('notSignificant'), t('notSignificantNote')) : '';
  const big = few ? '–' : shown(measure === 'list' ? top.n : top.value);
  const figure = `<div class="figure"><span class="numeral${few ? ' dim' : ''}">${escape(big)}</span><div class="what"><b>${escape(label)}</b><span class="detail">${escape(detail)}${tag}${chance}</span></div></div>`;

  // With too few answers for a number, no bar or table of them either.
  const counts = few ? '' : `${summary(question, row, optionName, percent, t, format, seed)}${together(question, optionName, t, format)}`;
  const whole = { n: top.n, value: few ? null : top.value };
  const html = `${open}${head}${figure}${agreement(question, t, format)}${counts}${breakdown(question, top, whole, measure === 'mean' ? t('mean') : label, dimensionName, shown, t, format, seed)}</section>`;
  return { html, finding: { figure: big, label, tags: `${tag}${chance}`, title: question.label, few } };
}

/** How much the reviewers agreed, as the live card says it: only where tasks were answered twice or more. */
function agreement(question: SnapshotQuestion, t: Words, format: Format): string {
  const metric = agreementMetric(question);
  const found = question.agreement && metric ? insightRows('agreement', [question.agreement], { metric })[0]?.agreement : undefined;
  if (!found || found.units === 0) return '';
  const units = format.number(found.units);
  let text: string;
  if (found.alpha === null) text = t('agreement.same', { units });
  else {
    const alpha = format.number(found.alpha, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    text = found.units < AGREEMENT_MIN_UNITS ? t('agreement.few', { alpha, units, min: AGREEMENT_MIN_UNITS }) : t('agreement.level', { alpha, units, level: t(`agreement.levels.${agreementLevel(found.alpha)}`) });
  }
  return `<p class="meta" title="${escape(t('agreement.note'))}"><b>${escape(t('agreement.title'))}</b> ${escape(text)}</p>`;
}

/** A multi's labels picked together, the most frequent first. */
function together(question: SnapshotQuestion, optionName: (key: string | null) => string, t: Words, format: Format): string {
  const lines = togetherLines(question.together ? insightRows('cooccurrence', [question.together])[0] : undefined);
  if (lines.length === 0) return '';
  const percent = (value: number) => format.number(value, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `<div class="block"><h3>${escape(t('together'))}</h3><ul class="bars">${lines
    .map((line) => `<li><span>${escape(`${optionName(line.a)} + ${optionName(line.b)}`)}</span><span></span><span class="num">${escape(`${format.number(line.n)} · ${percent(line.share)}`)}</span></li>`)
    .join('')}</ul></div>`;
}

function summary(question: SnapshotQuestion, row: InsightRow, optionName: (key: string | null) => string, percent: (v: number) => string, t: Words, format: Format, seed: string): string {
  const measure = question.measure;
  const place = (index: number, variant: string) => `<span class="key">${format.number(index + 1)}</span> <span class="num">${escape(variant)}</span>`;
  // Signed ends read badly around a dash (`span`); an interval of no width (every answer the same) says nothing.
  const between = (low: number | undefined, high: number | undefined, text: (v: number) => string, words: 'range' | 'span' = 'range') =>
    low !== undefined && high !== undefined && low !== high ? ` <span class="dim">${escape(t(words, { low: text(low), high: text(high) }))}</span>` : '';
  if (measure === 'rank') {
    // Every variant by its mean place, with how often it was first and its share of the duels (kept as the second count).
    const decimal = (value: number) => format.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const duels = question.spread ? insightRows('win_rate', [question.spread], { seed })[0] : undefined;
    return `<div class="block"><h3>${escape(t('order'))}</h3><div class="frame"><table><thead><tr><th>${escape(t('variant'))}</th><th class="right">${escape(t('meanPlace'))}</th><th class="right">${escape(t('firstPlace'))}</th><th class="right">${escape(t('duels'))}</th></tr></thead><tbody>${rankLines(row, duels)
      .map(
        (line, index) =>
          `<tr><td>${place(index, line.variant)}</td><td class="right num">${line.mean === null ? '–' : `${escape(decimal(line.mean))}${between(line.low, line.high, decimal)}`}</td><td class="right num">${line.n > 0 ? escape(percent(line.first / line.n)) : '–'}</td><td class="right num">${line.duels === null ? '–' : escape(percent(line.duels))}</td></tr>`,
      )
      .join('')}</tbody></table></div></div>`;
  }
  if (measure === 'scores') {
    // Every variant by its mean score, the hidden reference marked, each other against it in the same answers.
    const one = (value: number) => format.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const signed = (value: number) => format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const hasReference = row.reference !== undefined;
    const lines = scoreLines(row)
      .map((line, index) => {
        const name = `${place(index, line.variant)}${line.reference ? ` <span class="small">${escape(t('hiddenReference'))}</span>` : ''}`;
        const mean = line.mean === null ? '–' : `${escape(one(line.mean))}${between(line.low, line.high, one)}`;
        const median = line.median === null ? '–' : escape(format.number(line.median, { maximumFractionDigits: 1 }));
        const gap = line.against === null ? '–' : `${escape(signed(line.against.value))}${between(line.against.low, line.against.high, signed, 'span')}`;
        return `<tr><td>${name}</td><td class="right num">${mean}</td><td class="right num">${median}</td>${hasReference ? `<td class="right num">${gap}</td>` : ''}</tr>`;
      })
      .join('');
    const head = `<tr><th>${escape(t('variant'))}</th><th class="right">${escape(t('meanScore'))}</th><th class="right">${escape(t('medianScore'))}</th>${hasReference ? `<th class="right">${escape(t('againstReference'))}</th>` : ''}</tr>`;
    const high =
      hasReference && row.referenceHigh !== undefined
        ? `<p class="meta">${escape(t('referenceHigh', { high: format.number(row.referenceHigh), n: row.n, share: percent(row.n > 0 ? row.referenceHigh / row.n : 0) }))}</p>`
        : '';
    return `<div class="block"><h3>${escape(t('scoresTitle'))}</h3><div class="frame"><table><thead>${head}</thead><tbody>${lines}</tbody></table></div>${high}</div>`;
  }
  if (measure === 'best_worst') {
    const signed = (value: number) => format.number(value, { signDisplay: 'exceptZero', minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const share = (count: number, n: number) => (n > 0 ? escape(percent(count / n)) : '–');
    // The two ends are called what the company called them (frozen as the question's options).
    const endName = (end: 'best' | 'worst') => question.options.find((option) => option.key === end)?.label ?? end;
    return `<div class="block"><h3>${escape(t('scoresTitle'))}</h3><div class="frame"><table><thead><tr><th>${escape(t('variant'))}</th><th class="right">${escape(t('score'))}</th><th class="right">${escape(endName('best'))}</th><th class="right">${escape(endName('worst'))}</th></tr></thead><tbody>${endsLines(row)
      .map(
        (line, index) =>
          `<tr><td>${place(index, line.variant)}</td><td class="right num">${escape(signed(line.score))}${between(line.low, line.high, signed, 'span')}</td><td class="right num">${share(line.best, line.n)}</td><td class="right num">${share(line.worst, line.n)}</td></tr>`,
      )
      .join('')}</tbody></table></div></div>`;
  }
  const split = question.overall ? segments(measure, question.overall, question as unknown as Question) : [];
  if (split.length > 0) {
    const shown = split.filter((segment) => segment.share > 0);
    const text = (key: string, share: number) => escape(`${optionName(key)} ${percent(share)}`);
    return `<figure class="block" style="margin:0"><h3>${escape(t('distribution'))}</h3><div class="split">${shown
      .map((segment) => `<div class="${segment.look}" style="width:${(segment.share * 100).toFixed(3)}%">${segment.share >= 0.2 ? text(segment.key, segment.share) : ''}</div>`)
      .join('')}</div><figcaption class="legend">${shown.map((segment) => `<span><i class="${segment.look}"></i>${text(segment.key, segment.share)}</span>`).join('')}</figcaption></figure>`;
  }
  if (measure === 'win_rate' && row.ranking && row.ranking.length > 2) {
    const rates = row.value as Record<string, number>;
    return `<div class="block"><h3>${escape(t('ranking'))}</h3><div class="frame"><table><thead><tr><th>${escape(t('variant'))}</th><th class="right">${escape(t('strength'))}</th><th class="right">${escape(t('winRate'))}</th></tr></thead><tbody>${row.ranking
      .map(
        (rank, index) =>
          `<tr><td><span class="key">${format.number(index + 1)}</span> <span class="num">${escape(rank.variant)}</span></td><td class="right num">${escape(percent(rank.strength))} <span class="dim">${escape(t('range', { low: percent(rank.low), high: percent(rank.high) }))}</span></td><td class="right num">${escape(percent(rates[rank.variant] ?? 0))}</td></tr>`,
      )
      .join('')}</tbody></table></div></div>`;
  }
  if (measure === 'list') return '';
  const source = measure === 'mean' ? (question.spread ? insightRows('distribution', [question.spread])[0] : undefined) : row;
  if (!source || typeof source.value === 'number') return '';
  const values = source.value;
  // Under a mean: each value of a scale, the tens of a slider.
  const under = measure === 'mean' ? spreadKeys(question) : null;
  const keys = under
    ? under
    : measure === 'frequency'
        ? Object.keys(values).sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0) || a.localeCompare(b))
        : question.type === 'choice' && !picksSetItems(question)
          ? question.options.map((option) => option.key)
          : // A set's pick: the variants, the most picked first.
            Object.keys(values).sort((a, b) => (values[b] ?? 0) - (values[a] ?? 0) || a.localeCompare(b));
  const title = measure === 'frequency' ? t('labels') : t('distribution');
  return `<div class="block"><h3>${escape(title)}</h3><ul class="bars">${keys
    .map((key) => {
      const share = values[key] ?? 0;
      return `<li><span>${escape(under ? spreadName(question.type, key) : optionName(key))}</span><span class="track"><span style="width:${Math.max(share > 0 ? 1 : 0, share * 100).toFixed(3)}%"></span></span><span class="num">${escape(percent(share))}</span></li>`;
    })
    .join('')}</ul></div>`;
}

function breakdown(question: SnapshotQuestion, top: NonNullable<ReturnType<typeof headline>>, whole: { n: number; value: number | null }, valueName: string, dimensionName: (d: string) => string, shown: (v: number) => string, t: Words, format: Format, seed: string): string {
  if (!question.breakdown) return '';
  const measure: InsightMeasure = question.measure;
  const rows = insightRows(measure, question.breakdown, { seed });
  const by = Object.keys(question.breakdown[0]?.group ?? {})[0] ?? '';
  const numbers = measure !== 'list';
  // More of an option the form marks bad is worse; so is a place further down a ranking.
  const worseUp = measure === 'rank' || question.options.find((option) => option.key === top.key)?.tone === 'bad';
  const compared = rows.map((row) => ({ row, ...compare(row, top.key, top) }));
  const plain = isPlainMeasure(measure);
  const scale = Math.max(plain ? 0.5 : 0.1, ...compared.map((entry) => Math.abs(entry.difference ?? 0)));
  const differenceText = (difference: number) => format.number(plain ? difference : difference * 100, { signDisplay: 'exceptZero', minimumFractionDigits: 1, maximumFractionDigits: plain ? 2 : 1 });
  const bar = (difference: number | null) => {
    if (difference === null) return '';
    const width = `${Math.max(difference === 0 ? 0 : 0.15, Math.min(1, Math.abs(difference) / scale) * 4.5).toFixed(3)}rem`;
    const low = difference < 0;
    const tone = low === worseUp ? 'good' : 'bad';
    const text = `<span class="num ${difference === 0 ? 'dim' : tone}">${escape(differenceText(difference))}</span>`;
    return `<span class="diff"><span>${low ? `${text}<i class="bg-${tone}" style="width:${width}"></i>` : ''}</span><span>${low ? '' : `<i class="bg-${tone}" style="width:${width}"></i>${text}`}</span></span>`;
  };
  // The difference is from the whole, in points for a share and in the measure's own units otherwise.
  const header = `<tr><th>${escape(dimensionName(by))}</th><th class="right">${escape(t('n'))}</th>${numbers ? `<th class="right">${escape(valueName)}</th><th>${escape(plain ? t('difference') : t('differencePoints'))}</th>` : ''}</tr>`;
  // The whole first, so each group's difference is read against a number on the page.
  const wholeRow = `<tr class="whole"><td>${escape(t('overall'))}</td><td class="right num">${format.number(whole.n)}</td>${numbers ? `<td class="right num">${whole.value === null ? '–' : escape(shown(whole.value))}</td><td></td>` : ''}</tr>`;
  const body = compared
    .map(({ row, value, difference }) => {
      const group = row.group[by];
      const groupName = group === null || group === undefined ? `<span class="dim">${escape(t('empty'))}</span>` : escape(segmentValue(t, by, group) ?? String(group));
      // Too few for a number is said in its place; between that and thirty, the number carries a tag beside it.
      const few = notEnough(row.n);
      const small = directional(row.n) && !few ? ` <span class="tag">${escape(t('directional'))}</span>` : '';
      return `<tr><td>${groupName}</td><td class="right num">${format.number(row.n)}</td>${numbers ? `<td class="right num">${value === null || few ? '–' : `${escape(shown(value))}${small}`}</td><td>${few ? `<span class="small">${escape(t('notEnough'))}</span>` : bar(difference)}</td>` : ''}</tr>`;
    })
    .join('');
  return `<div class="block"><h3>${escape(t('by', { name: dimensionName(by) }))}</h3><div class="frame"><table><thead>${header}</thead><tbody>${wholeRow}${body}</tbody></table></div></div>`;
}
