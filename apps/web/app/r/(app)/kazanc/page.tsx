import type { Metadata } from 'next';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { formatMoney, isLocale } from '@hakemli/core';
import { reviewerEarnings } from '@hakemli/db';
import { Card, EmptyState, SectionTitle } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.earnings');
  return { title: t('title') };
}

/**
 * What this person earned (D-046, docs/design/comps/mobile-4-earnings.jpg): what is payable as the one large figure,
 * what is still waiting and the day the next of it becomes payable, then a line per study. Paying out is not built yet.
 */
export default async function ReviewerEarnings() {
  await requireReviewer(reviewerPath('kazanc'));
  const data = await reviewerEarnings(await serverSupabase());
  const t = await getTranslations('reviewer.earnings');
  const format = await getFormatter();
  const locale = await getLocale();
  const money = (minor: number) => formatMoney(minor, data.currency, isLocale(locale) ? locale : 'tr');
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[56ch] text-sm text-muted">{t('lead')}</p>
      </header>

      {data.studies.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <>
          <section className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <span className="text-[0.8125rem] text-muted">{t('payable')}</span>
              <span className="type-numeral text-6xl text-ink">{money(data.payable)}</span>
              <span className="text-[0.8125rem] text-muted">{t('payoutNotYet')}</span>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <Card className="flex flex-col gap-1 p-4">
                <dt className="text-[0.8125rem] text-muted">{t('pending')}</dt>
                <dd className="type-numeral text-2xl text-ink">{money(data.pending)}</dd>
                {data.nextPayableAt && <dd className="text-[0.75rem] text-muted">{t('nextOn', { date: day(data.nextPayableAt) })}</dd>}
              </Card>
              <Card className="flex flex-col gap-1 p-4">
                <dt className="text-[0.8125rem] text-muted">{t('paid')}</dt>
                <dd className="type-numeral text-2xl text-ink">{money(data.paid)}</dd>
              </Card>
            </dl>
          </section>

          <section className="flex flex-col gap-3">
            <SectionTitle>{t('byStudy')}</SectionTitle>
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
              {data.studies.map((row) => (
                <li key={row.study} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm break-words text-ink">{row.name}</span>
                    <span className="text-[0.8125rem] text-muted">{t('studyLine', { org: row.org, answers: row.answers, date: day(row.lastAt) })}</span>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="font-mono text-sm text-good">{money(row.pending + row.payable + row.paid)}</span>
                    {row.pending > 0 && <span className="text-[0.75rem] text-muted">{t('pendingPart', { amount: money(row.pending) })}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
