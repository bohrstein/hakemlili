import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { EmptyState } from '@hakemli/ui';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.tasks');
  return { title: t('title') };
}

/** The reviewer app's home: the tasks this person may take (D-046). Panels and their studies fill it (`P1B-03`). */
export default async function ReviewerTasks() {
  await requireReviewer(reviewerPath());
  const t = await getTranslations('reviewer.tasks');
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
