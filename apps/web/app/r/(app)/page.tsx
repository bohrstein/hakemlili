import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { formatMoney, isLocale } from '@hakemli/core';
import { myPanels, reviewerTasks } from '@hakemli/db';
import { Badge, Card, EmptyState, SectionTitle, buttonClass, cn } from '@hakemli/ui';
import { CodeEntry } from '@/components/reviewer/JoinPanel';
import { deskPath, reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.tasks');
  return { title: t('title') };
}

/**
 * The reviewer app's home: the tasks this person may take (D-046), from the panels they are in. Someone not yet ready
 * is asked first for their texts and profile; a code someone gave them joins a panel.
 */
export default async function ReviewerTasks() {
  const me = await requireReviewer(reviewerPath());
  const supabase = await serverSupabase();
  const [tasks, panels] = await Promise.all([reviewerTasks(supabase), myPanels(supabase)]);
  const t = await getTranslations('reviewer.tasks');
  const format = await getFormatter();
  const locale = await getLocale();
  const open = tasks.filter((task) => task.left > 0);

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[56ch] text-sm text-muted">{t('lead')}</p>
      </header>

      {!me.ready && (
        <Card className="flex flex-col items-start gap-3 p-5">
          <h2 className="type-heading text-ink">{t('notReadyTitle')}</h2>
          <p className="max-w-[56ch] text-sm text-muted">{t('notReadyBody')}</p>
          <Link href={reviewerPath('basla')} className={buttonClass({ variant: 'primary' })}>
            {t('notReadyAction')}
          </Link>
        </Card>
      )}

      {open.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="flex flex-col gap-3">
          {open.map((task) => (
            <li key={task.study}>
              <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-col gap-1">
                  <h2 className="type-heading break-words text-ink">{task.name}</h2>
                  <p className="text-[0.8125rem] text-muted">{t('from', { org: task.org, panel: task.panel })}</p>
                  <p className="text-sm text-ink">
                    {t('left', { left: format.number(task.left) })}
                    {task.secondsPerTask !== null && <span className="text-muted"> · {t('perTask', { seconds: task.secondsPerTask })}</span>}
                  </p>
                  {/* What a task pays, before it is taken (docs/product/money.md). */}
                  {task.rewardMinor !== null && task.currency !== null && (
                    <p className="text-sm text-good">{t('reward', { amount: formatMoney(task.rewardMinor, task.currency, isLocale(locale) ? locale : 'tr') })}</p>
                  )}
                </div>
                {me.ready ? (
                  <Link href={deskPath(task.study)} className={buttonClass({ variant: 'primary' }, 'w-full justify-center sm:w-auto')}>
                    {task.done > 0 ? t('continue') : t('start')}
                  </Link>
                ) : (
                  <span className={cn(buttonClass({ variant: 'soft' }, 'w-full justify-center sm:w-auto'), 'pointer-events-none opacity-60')} aria-disabled>
                    {t('start')}
                  </span>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      <section className="flex flex-col gap-3">
        <SectionTitle>{t('panelsTitle')}</SectionTitle>
        {panels.length > 0 && (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
            {panels.map((panel) => (
              <li key={`${panel.org}-${panel.panel}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm text-ink">{panel.panel}</span>
                  <span className="text-[0.8125rem] text-muted">
                    {panel.org} · <span className="font-mono">{panel.code}</span>
                  </span>
                </div>
                <Badge tone={panel.state === 'active' ? 'good' : panel.state === 'requested' ? 'new' : 'neutral'}>{t(`panelStates.${panel.state}`)}</Badge>
              </li>
            ))}
          </ul>
        )}
        <Card className="p-5">
          <CodeEntry />
        </Card>
      </section>
    </div>
  );
}
