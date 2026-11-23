import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { reviewerProfile } from '@hakemli/db';
import { Button, Card, SectionTitle } from '@hakemli/ui';
import { ProfileSettings } from '@/components/reviewer/ProfileSettings';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.profile');
  return { title: t('title') };
}

/** The person's account, profile, texts and data (D-046). */
export default async function ReviewerProfilePage() {
  const me = await requireReviewer(reviewerPath('profil'));
  const data = await reviewerProfile(await serverSupabase());
  const t = await getTranslations('reviewer.profile');
  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[56ch] text-sm text-muted">{t('lead')}</p>
      </header>
      <ProfileSettings email={me.email} data={data} />
      <section className="flex flex-col gap-3">
        <SectionTitle>{t('account')}</SectionTitle>
        <Card className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-0.5">
            <span className="text-[0.8125rem] text-muted">{t('email')}</span>
            <span className="text-sm break-all text-ink">{me.email}</span>
          </div>
          <form action="/auth/signout" method="post">
            <input type="hidden" name="door" value="reviewer" />
            <Button type="submit" variant="secondary">
              {t('signOut')}
            </Button>
          </form>
        </Card>
      </section>
    </div>
  );
}
