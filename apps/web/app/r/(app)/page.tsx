import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { Card, EmptyState, buttonClass } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.tasks');
  return { title: t('title') };
}

/**
 * The reviewer app's home: the tasks this person may take (D-046). Someone not yet ready is asked first for their
 * texts and profile. Panels and their studies fill the list (`P1B-03`).
 */
export default async function ReviewerTasks() {
  const me = await requireReviewer(reviewerPath());
  const t = await getTranslations('reviewer.tasks');
  return (
    <div className="flex flex-col gap-8">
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
      <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
    </div>
  );
}
