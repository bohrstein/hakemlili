import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JoinPanel } from '@/components/reviewer/JoinPanel';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.join');
  return { title: t('title') };
}

/**
 * The page a panel's link opens (D-046). Someone without an account signs up at the reviewer door and comes back here.
 * The code is only shown and sent: whether it opens a panel is the database's to say, when the person asks to join.
 */
export default async function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const value = decodeURIComponent(code).slice(0, 40);
  await requireReviewer(reviewerPath('katil', value));
  const t = await getTranslations('reviewer.join');
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
      </header>
      <JoinPanel code={value} />
    </div>
  );
}
