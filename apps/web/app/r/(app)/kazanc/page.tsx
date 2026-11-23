import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EmptyState } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.earnings');
  return { title: t('title') };
}

/** What this person has earned (D-046). The earnings record fills it (`P1B-05`). */
export default async function ReviewerEarnings() {
  await requireReviewer(reviewerPath('kazanc'));
  const t = await getTranslations('reviewer.earnings');
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[56ch] text-sm text-muted">{t('lead')}</p>
      </header>
      <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
    </div>
  );
}
