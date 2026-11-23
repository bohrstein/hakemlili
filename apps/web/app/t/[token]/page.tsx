import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { peekLink } from '@hakemli/db';
import { EmptyState, StandalonePage } from '@hakemli/ui';
import { PublicStart } from '@/components/public/PublicStart';
import { currentReviewer } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('publicTest');
  // A link's study stays out of the title: a preview of the address shows nothing of it.
  return { title: t('title'), robots: { index: false, follow: false } };
}

const TOKEN = /^[2-9a-hj-np-z]{32}$/;

/**
 * A study's public link (D-046). Anyone may open it: it says what the study is and how long it takes, and lets the
 * visitor in with an account or without one. Every token that opens nothing gets the same page.
 */
export default async function PublicTestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const t = await getTranslations('publicTest');
  const study = TOKEN.test(token) ? await peekLink(await serverSupabase(), token).catch(() => null) : null;
  if (!study) {
    return (
      <StandalonePage>
        <EmptyState heading={1} title={t('goneTitle')} body={t('gone')} />
      </StandalonePage>
    );
  }
  const me = await currentReviewer().catch(() => null);
  const session = me === null ? 'none' : me.anonymous ? 'anonymous' : 'account';
  return (
    <StandalonePage>
      <PublicStart token={token} study={study} session={session} />
    </StandalonePage>
  );
}
