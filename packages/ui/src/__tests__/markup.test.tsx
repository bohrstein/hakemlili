import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '@hakemli/core';
import { Badge } from '../Badge';
import { Status } from '../Status';
import { Brand, BrandMark } from '../Brand';
import { Card } from '../Card';
import { CodeBlock } from '../CodeBlock';
import { Button, buttonClass } from '../Button';
import { EmptyState } from '../EmptyState';
import { Field, Input, Select, Textarea } from '../Field';
import { FrameStrip } from '../FrameStrip';
import { Progress } from '../Progress';
import { DataSquare, SectionTitle } from '../SectionTitle';
import { Segmented } from '../Segmented';
import { Tiles } from '../Tiles';
import { StandalonePage } from '../StandalonePage';
import { TBody, TD, TH, TR, Table } from '../Table';
import { Tab, TabList, TabPanel, Tabs } from '../Tabs';

/** What a screen reader and a keyboard are given, read from the HTML each component renders. Looks are checked in the browser. */
const html = renderToStaticMarkup;
const attr = (markup: string, tag: string, name: string) => new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]*)"`).exec(markup)?.[1];

describe('Button', () => {
  it('is a plain button unless told otherwise, so it never submits a form by accident', () => {
    expect(attr(html(<Button>Kaydet</Button>), 'button', 'type')).toBe('button');
    expect(attr(html(<Button type="submit">Kaydet</Button>), 'button', 'type')).toBe('submit');
  });

  it('announces its key and shows it as a key cap', () => {
    const markup = html(<Button kbd="S">Kaydet</Button>);
    expect(attr(markup, 'button', 'aria-keyshortcuts')).toBe('S');
    expect(markup).toContain('<kbd>S</kbd>');
  });

  it('is disabled and busy while its action runs', () => {
    const markup = html(<Button loading>Kaydet</Button>);
    expect(markup).toMatch(/<button[^>]*\sdisabled=""/);
    expect(attr(markup, 'button', 'aria-busy')).toBe('true');
    expect(attr(html(<Button>Kaydet</Button>), 'button', 'aria-busy')).toBeUndefined();
  });

  it('gives a link the same classes', () => {
    expect(attr(html(<Button variant="primary">x</Button>), 'button', 'class')).toBe(buttonClass({ variant: 'primary' }));
  });
});

describe('Field', () => {
  it('ties the label to its control', () => {
    const markup = html(
      <Field label="E-posta">
        <Input type="email" />
      </Field>,
    );
    expect(attr(markup, 'input', 'id')).toBeTruthy();
    expect(attr(markup, 'label', 'for')).toBe(attr(markup, 'input', 'id'));
    // Read as attributes: the class list names `aria-invalid:` as a variant.
    expect(attr(markup, 'input', 'aria-invalid')).toBeUndefined();
    expect(attr(markup, 'input', 'aria-describedby')).toBeUndefined();
  });

  it('reads the error, then the hint, with the control and marks it invalid', () => {
    const markup = html(
      <Field label="E-posta" hint="Şirket adresiniz" error="Bu adres davetli değil">
        <Input />
      </Field>,
    );
    const described = attr(markup, 'input', 'aria-describedby')?.split(' ') ?? [];
    expect(described).toHaveLength(2);
    expect(markup).toMatch(new RegExp(`<p id="${described[0]}" role="alert"[^>]*>Bu adres davetli değil</p>`));
    expect(markup).toMatch(new RegExp(`<p id="${described[1]}"[^>]*>Şirket adresiniz</p>`));
    expect(attr(markup, 'input', 'aria-invalid')).toBe('true');
  });

  it('does the same for a textarea and a select', () => {
    for (const control of [<Textarea key="t" />, <Select key="s"><option>a</option></Select>]) {
      const markup = html(
        <Field label="Not" error="Gerekli">
          {control}
        </Field>,
      );
      const tag = markup.includes('<textarea') ? 'textarea' : 'select';
      expect(attr(markup, 'label', 'for')).toBe(attr(markup, tag, 'id'));
      expect(attr(markup, tag, 'aria-invalid')).toBe('true');
    }
  });

  it('lets a control outside a field keep its own id', () => {
    expect(attr(html(<Input id="q" />), 'input', 'id')).toBe('q');
  });
});

describe('Tabs', () => {
  const markup = html(
    <Tabs defaultValue="b">
      <TabList label="Sonuçlar">
        <Tab value="a">Özet</Tab>
        <Tab value="b">Cevaplar</Tab>
      </TabList>
      <TabPanel value="a">A</TabPanel>
      <TabPanel value="b">B</TabPanel>
    </Tabs>,
  );
  const tabs = [...markup.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);

  it('names the list and marks one tab as selected', () => {
    expect(markup).toMatch(/<div role="tablist" aria-label="Sonuçlar"/);
    expect(tabs.map((tab) => /aria-selected="(\w+)"/.exec(tab)?.[1])).toEqual(['false', 'true']);
  });

  it('puts only the selected tab in the tab order, so Tab leaves the list and arrows move inside it', () => {
    expect(tabs.map((tab) => /tabindex="(-?\d)"/.exec(tab)?.[1])).toEqual(['-1', '0']);
  });

  it('renders only the open panel and ties it to its tab', () => {
    expect(markup).not.toContain('>A</div>');
    const panelLabel = /<div role="tabpanel"[^>]*aria-labelledby="([^"]+)"/.exec(markup)?.[1];
    expect(tabs[1]).toContain(`id="${panelLabel}"`);
    expect(tabs[1]).toMatch(/aria-controls="[^"]+"/);
    expect(tabs[0]).not.toContain('aria-controls');
  });
});

describe('Table', () => {
  it('becomes a focusable, named region only when it is given a label', () => {
    expect(html(<Table><tbody /></Table>)).not.toContain('tabindex');
    const labelled = html(<Table label="Üyeler"><tbody /></Table>);
    expect(labelled).toMatch(/role="region" aria-label="Üyeler" tabindex="0"/);
  });

  it('keeps a screen-reader-only header inside its scrolling frame, so a wide table does not widen the page', () => {
    const frame = (attr(html(<Table><tbody /></Table>), 'div', 'class') ?? '').split(' ');
    expect(frame).toContain('overflow-x-auto');
    expect(frame).toContain('relative');
  });

  it('scopes a header to its column and lines numbers up on the right in mono', () => {
    expect(attr(html(<table><thead><tr><TH numeric>Görev</TH></tr></thead></table>), 'th', 'scope')).toBe('col');
    const cell = attr(html(<table><tbody><tr><TD numeric>12</TD></tr></tbody></table>), 'td', 'class') ?? '';
    for (const name of ['text-right', 'font-mono', 'tabular-nums']) expect(cell).toContain(name);
  });
});

describe('CodeBlock', () => {
  it('names the code as a focusable region and keeps the copy button outside it', () => {
    const markup = html(<CodeBlock code={'aws s3 ls\n  --region eu-central-1'} label="Komut" copyLabel="Kopyala" />);
    expect(markup).toMatch(/<pre role="region" aria-label="Komut" tabindex="0"/);
    expect(markup).toContain('aws s3 ls\n  --region eu-central-1');
    const pre = markup.slice(markup.indexOf('<pre'), markup.indexOf('</pre>'));
    expect(pre).not.toContain('<button');
    expect(markup).toMatch(/<button[^>]*>Kopyala<\/button>/);
  });
});

describe('Table row', () => {
  it('says which row the keyboard is on', () => {
    expect(attr(html(<table><tbody><TR current><td /></TR></tbody></table>), 'tr', 'aria-current')).toBe('true');
    expect(attr(html(<table><tbody><TR><td /></TR></tbody></table>), 'tr', 'aria-current')).toBeUndefined();
  });
});

describe('Progress', () => {
  it('is a named progress bar with its numbers', () => {
    const markup = html(<Progress value={37} max={100} label="Görev ilerlemesi" />);
    expect(markup).toMatch(/role="progressbar" aria-label="Görev ilerlemesi" aria-valuemin="0" aria-valuemax="100" aria-valuenow="37"/);
    expect(markup).toContain('width:37%');
  });

  it('never draws more than all or less than nothing, and survives an empty total', () => {
    expect(html(<Progress value={140} max={100} label="x" />)).toContain('width:100%');
    expect(html(<Progress value={-5} max={100} label="x" />)).toContain('width:0%');
    expect(html(<Progress value={3} max={0} label="x" />)).toContain('width:0%');
    expect(attr(html(<Progress value={140} max={100} label="x" />), 'div', 'aria-valuenow')).toBe('100');
  });
});

describe('Segmented', () => {
  const markup = html(
    <Segmented
      label="Kırılım"
      value="length"
      onChange={() => {}}
      options={[
        { value: 'style', label: 'Stil' },
        { value: 'length', label: 'Süre' },
      ]}
    />,
  );
  const radios = [...markup.matchAll(/<input[^>]*>/g)].map((m) => m[0]);

  it('is one named group of radio buttons that share a name, so arrow keys move the choice', () => {
    expect(markup).toMatch(/<div role="radiogroup" aria-label="Kırılım"/);
    expect(radios).toHaveLength(2);
    const names = radios.map((radio) => /name="([^"]+)"/.exec(radio)?.[1]);
    expect(names[0]).toBeTruthy();
    expect(names[0]).toBe(names[1]);
  });

  it('checks the chosen one only', () => {
    expect(radios.map((radio) => radio.includes('checked=""'))).toEqual([false, true]);
  });
});

describe('Tiles', () => {
  const markup = html(
    <Tiles
      label="Form"
      value="ab"
      onChange={() => {}}
      options={[
        { value: 'rating', label: 'Puanlama', hint: 'Tek öğe' },
        { value: 'ab', label: 'A/B', hint: 'İki öğe', note: 'Öneri' },
        { value: 'later', label: 'Sonra', disabled: true },
      ]}
    />,
  );
  const radios = [...markup.matchAll(/<input[^>]*>/g)].map((m) => m[0]);

  it('is one named group of radio buttons sharing a name, with the chosen one checked', () => {
    expect(markup).toMatch(/<div role="radiogroup" aria-label="Form"/);
    const names = new Set(radios.map((radio) => /name="([^"]+)"/.exec(radio)?.[1]));
    expect(names.size).toBe(1);
    expect(radios.map((radio) => radio.includes('checked=""'))).toEqual([false, true, false]);
  });

  it('marks only the chosen tile, and keeps a choice that is not open yet out of reach', () => {
    expect(markup.match(/bg-mark/g)).toHaveLength(1);
    expect(radios[2]).toContain('disabled=""');
    expect(markup).toContain('Öneri');
  });

  it('may have nothing chosen yet', () => {
    const none = html(<Tiles label="Form" value={null} onChange={() => {}} options={[{ value: 'a', label: 'A' }]} />);
    expect(none).not.toContain('checked=""');
    expect(none).not.toContain('bg-mark');
  });
});

describe('Brand and motif', () => {
  it('names the product once, as the label of the logo; the mark alone is decoration', () => {
    const markup = html(<Brand />);
    expect(markup.split(PRODUCT_NAME)).toHaveLength(2);
    expect(markup).toMatch(new RegExp(`^<svg role="img" aria-label="${PRODUCT_NAME}"`));
    expect(html(<BrandMark />)).toMatch(/^<svg aria-hidden="true"/);
    expect(html(<BrandMark />)).not.toContain(PRODUCT_NAME);
  });

  it('draws as many frames as asked, marks the chosen ones, and stays out of the reading order', () => {
    const markup = html(<FrameStrip frames={4} marked={[1, 3]} />);
    expect(attr(markup, 'span', 'aria-hidden')).toBe('true');
    expect(markup.match(/aspect-\[4\/3\]/g)).toHaveLength(4);
    expect(markup.match(/bg-mark/g)).toHaveLength(2);
  });
});

describe('StandalonePage', () => {
  it('has one main region, with the mark above it', () => {
    const markup = html(<StandalonePage>İçerik</StandalonePage>);
    expect(markup.match(/<main/g)).toHaveLength(1);
    expect(markup.indexOf(PRODUCT_NAME)).toBeLessThan(markup.indexOf('<main'));
  });

  it('splits in two only when it is given a picture', () => {
    expect(html(<StandalonePage>İçerik</StandalonePage>)).not.toContain('lg:grid-cols-');
    const withMedia = html(<StandalonePage media={<img alt="" />}>İçerik</StandalonePage>);
    expect(withMedia).toContain('lg:grid-cols-');
    expect(withMedia).toContain('<img alt=""/>');
  });
});

describe('EmptyState', () => {
  it('puts its title at the heading level the page asks for', () => {
    expect(html(<EmptyState title="Henüz çalışma yok" />)).toContain('<h2');
    expect(html(<EmptyState title="Sayfa bulunamadı" heading={1} />)).toContain('<h1');
  });

  it('stands an empty strip of frames where the content will be', () => {
    const markup = html(<EmptyState title="Henüz çalışma yok" />);
    expect(markup).not.toContain('bg-mark');
    expect(markup.indexOf('aria-hidden="true"')).toBeLessThan(markup.indexOf('<h2'));
  });
});

describe('Badge', () => {
  it('is a word, never a control, and says its tone in its words', () => {
    const markup = html(<Badge tone="new">Yeni</Badge>);
    expect(markup).toMatch(/^<span\b/);
    expect(markup).toContain('>Yeni</span>');
    expect(markup).not.toMatch(/<button|role=/);
  });
});

describe('Status', () => {
  it('is a hidden dot and the state in words, coloured by its tone and muted when neutral', () => {
    const markup = html(<Status tone="good">Yayında</Status>);
    expect(markup).toMatch(/^<span\b/);
    expect(markup).toContain('text-good');
    expect(markup).toMatch(/<span aria-hidden="true" class="[^"]*bg-good[^"]*"><\/span>Yayında<\/span>$/);
    expect(html(<Status>Taslak</Status>)).toContain('text-muted');
    for (const tone of ['bad', 'warn', 'info'] as const) expect(html(<Status tone={tone}>x</Status>)).toContain(`bg-${tone}`);
  });
});

describe('a tinted table row', () => {
  it('is faintly tinted by its tone and keeps a full fill for the keyboard row', () => {
    const rows = html(<Table><TBody><TR tone="bad"><TD>a</TD></TR><TR><TD>b</TD></TR><TR tone="warn" current><TD>c</TD></TR></TBody></Table>);
    expect(rows).toContain('bg-bad/6');
    expect(rows).toContain('bg-warn/6');
    expect(rows).toContain('hover:bg-fill/60');
    expect(rows).toContain('aria-current="true"');
    expect(rows).toContain('aria-[current]:bg-fill');
  });
});

describe('Card', () => {
  it('is a div unless it is named as something else', () => {
    expect(html(<Card>İçerik</Card>)).toMatch(/^<div\b/);
    expect(html(<Card as="section">İçerik</Card>)).toMatch(/^<section\b/);
    expect(html(<Card as="li">İçerik</Card>)).toMatch(/^<li\b/);
  });
});

describe('SectionTitle', () => {
  it('is a heading of the rank it is given, and its square is hidden from a screen reader', () => {
    const markup = html(<SectionTitle level={3}>Zeka</SectionTitle>);
    expect(markup).toMatch(/^<h3\b/);
    expect(markup).toContain('>Zeka</span></h3>');
    expect(markup).toMatch(/<span aria-hidden="true"[^>]*bg-ink/);
    expect(html(<SectionTitle>Zeka</SectionTitle>)).toMatch(/^<h2\b/);
  });

  it('paints its square in a data colour when it heads a chart of that colour', () => {
    expect(html(<SectionTitle color="data-3">Maliyet</SectionTitle>)).toMatch(/<span aria-hidden="true"[^>]*bg-data-3/);
    expect(html(<DataSquare color="data-2" />)).toMatch(/bg-data-2/);
  });
});
