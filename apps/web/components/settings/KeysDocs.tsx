'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { CaretDownIcon, CodeBlock, DownloadSimpleIcon, TBody, TD, TH, THead, TR, Table, buttonClass, useToast } from '@hakemli/ui';

/**
 * In-page documentation for API keys (D-044). One toggle opens the whole reference; a sticky table of contents on the
 * right jumps to each section. No per-heading accordion: the reader scans or skims, not clicks through tabs. The agent
 * skill file is a download link at the end.
 */
const SECTIONS = ['whatIs', 'agent', 'http', 'cli', 'errors', 'budget'] as const;
type Section = (typeof SECTIONS)[number];

const COMMANDS = ['whoami', 'connections', 'datasets', 'dataset', 'import', 'studyValidate', 'studySave', 'studyPublish', 'results'] as const;
const CODES = ['signedOut', 'forbidden', 'invalid', 'notFound', 'inUse', 'overBudget', 'tooOften', 'unavailable'] as const;
const STATUS: Record<(typeof CODES)[number], string> = {
  signedOut: '401',
  forbidden: '403',
  invalid: '400',
  notFound: '404',
  inUse: '409',
  overBudget: '429',
  tooOften: '429',
  unavailable: '503',
};
const WIRE: Record<(typeof CODES)[number], string> = {
  signedOut: 'signed_out',
  forbidden: 'forbidden',
  invalid: 'invalid',
  notFound: 'not_found',
  inUse: 'in_use',
  overBudget: 'over_budget',
  tooOften: 'too_often',
  unavailable: 'unavailable',
};

// A stable prefix so our section ids never collide with another part of the page.
const ID = (slug: Section) => `keys-docs-${slug}`;

export function KeysDocs({ apiAddress }: { apiAddress: string }) {
  const t = useTranslations('keys.docs');
  const tDone = useTranslations('keys.done');
  const tCopy = useTranslations('keys');
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const copied = () => toast.show({ title: tDone('copied') });

  const originOnly = apiAddress.replace(/\/api\/v1$/, '');

  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setOpen((it) => !it)}
        aria-expanded={open}
        aria-controls="keys-docs-body"
        aria-label={open ? t('hide') : t('show')}
        className="group flex w-full items-start justify-between gap-6 rounded-lg border border-line bg-surface p-5 text-left transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current pointer-coarse:min-h-11"
      >
        <span className="flex min-w-0 flex-col gap-2">
          <span className="type-heading text-ink">{t('heading')}</span>
          <span className="max-w-[70ch] text-sm text-muted">{t('intro')}</span>
        </span>
        <CaretDownIcon weight="bold" aria-hidden className={`mt-1 size-5 shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div id="keys-docs-body" className="grid gap-x-10 gap-y-6 rounded-lg border border-line bg-surface p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_14rem]">
          <article className="flex min-w-0 flex-col gap-10 text-ink">
            <Section id={ID('whatIs')} title={t('sections.whatIs.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.whatIs.body')}</p>
            </Section>

            <Section id={ID('agent')} title={t('sections.agent.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.agent.body')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <a href="/api/skill" download="hakemli-skill.md" className={buttonClass({ variant: 'primary' })}>
                  <DownloadSimpleIcon weight="bold" className="size-4" aria-hidden />
                  {t('sections.agent.download')}
                </a>
                <span className="text-[0.8125rem] text-muted">{t('sections.agent.downloadHint')}</span>
              </div>
            </Section>

            <Section id={ID('http')} title={t('sections.http.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.http.body', { api: apiAddress })}</p>
              <CodeBlock
                label={t('sections.http.curlLabel')}
                copyLabel={tCopy('copy')}
                code={`curl -H "Authorization: Bearer $HAKEMLI_KEY" ${apiAddress}/whoami`}
                onCopied={copied}
              />
              <CodeBlock
                label={t('sections.http.fetchLabel')}
                copyLabel={tCopy('copy')}
                code={`const r = await fetch("${apiAddress}/rpc/console_datasets", {\n  method: "POST",\n  headers: {\n    "authorization": \`Bearer \${process.env.HAKEMLI_KEY}\`,\n    "content-type": "application/json"\n  },\n  body: JSON.stringify({ p_org: "<organization-id>" })\n});\nconst { data } = await r.json();`}
                onCopied={copied}
              />
            </Section>

            <Section id={ID('cli')} title={t('sections.cli.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.cli.body')}</p>
              <CodeBlock
                label={t('sections.cli.setupLabel')}
                copyLabel={tCopy('copy')}
                code={`export HAKEMLI_API=${originOnly}\nread -s HAKEMLI_KEY && export HAKEMLI_KEY`}
                onCopied={copied}
              />
              <CodeBlock label={t('sections.cli.verifyLabel')} copyLabel={tCopy('copy')} code={`hakemli whoami`} onCopied={copied} />
              <div className="flex flex-col gap-2">
                <h4 className="text-[0.8125rem] font-medium text-ink">{t('sections.cli.commandsTitle')}</h4>
                <Table label={t('sections.cli.commandsTitle')}>
                  <TBody>
                    {COMMANDS.map((command) => (
                      <TR key={command}>
                        <TD className="font-mono text-[0.8125rem] whitespace-nowrap text-ink">{commandLabel(command)}</TD>
                        <TD className="text-sm text-muted">{t(`sections.cli.commands.${command}`)}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </div>
            </Section>

            <Section id={ID('errors')} title={t('sections.errors.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.errors.body')}</p>
              <Table label={t('sections.errors.tableTitle')}>
                <THead>
                  <TR>
                    <TH>{t('sections.errors.codeHeader')}</TH>
                    <TH>{t('sections.errors.statusHeader')}</TH>
                    <TH>{t('sections.errors.meaningHeader')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {CODES.map((code) => (
                    <TR key={code}>
                      <TD className="font-mono text-[0.8125rem] whitespace-nowrap text-ink">{WIRE[code]}</TD>
                      <TD className="tabular-nums text-muted">{STATUS[code]}</TD>
                      <TD className="text-sm text-muted">{t(`sections.errors.codes.${code}`)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </Section>

            <Section id={ID('budget')} title={t('sections.budget.title')}>
              <p className="max-w-[70ch] whitespace-pre-line text-sm text-muted">{t('sections.budget.body')}</p>
            </Section>
          </article>

          <nav aria-label={t('tocHeading')} className="hidden self-start md:sticky md:top-6 md:block">
            <p className="mb-2 text-[0.75rem] font-medium tracking-wide text-muted uppercase">{t('tocHeading')}</p>
            <ol className="flex flex-col gap-1 border-l border-line pl-3">
              {SECTIONS.map((slug) => (
                <li key={slug}>
                  <a
                    href={`#${ID(slug)}`}
                    className="block py-1 text-sm text-muted transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
                  >
                    {t(`sections.${slug}.title`)}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </div>
      )}
    </section>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-6 flex-col gap-3">
      <h3 className="type-heading text-ink">{title}</h3>
      {children}
    </section>
  );
}

function commandLabel(command: (typeof COMMANDS)[number]): string {
  switch (command) {
    case 'studyValidate':
      return 'hakemli study validate';
    case 'studySave':
      return 'hakemli study save';
    case 'studyPublish':
      return 'hakemli study publish';
    default:
      return `hakemli ${command}`;
  }
}
