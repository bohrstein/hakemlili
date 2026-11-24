import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { reviewerProfile } from '@hakemli/db';
import { Onboarding } from '@/components/reviewer/Onboarding';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.onboarding');
  return { title: t('title') };
}

/** Before the first task: the texts and the profile (D-046). Someone already ready goes on to their tasks. */
export default async function ReviewerStart() {
  await requireReviewer(reviewerPath('basla'));
  const data = await reviewerProfile(await serverSupabase());
  if (data.ready) redirect(reviewerPath());
  return <Onboarding initial={data} />;
}
