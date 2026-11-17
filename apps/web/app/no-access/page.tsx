import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Button, EmptyState, StandalonePage } from '@hakemli/ui';
import { requireUser } from '@/lib/session';

/** Signed in, but a member of nothing: an invitation was withdrawn, or was written to another address. */
export default async function NoAccess() {
  const me = await requireUser();
  if (me.orgs.length > 0) redirect('/');
  const t = await getTranslations('noAccess');
  return (
    <StandalonePage>
      <EmptyState
        heading={1}
        title={t('title')}
        body={t('body', { email: me.email ?? '' })}
        action={
          <form action="/auth/signout" method="post">
            <Button type="submit">{t('signOut')}</Button>
          </form>
        }
      />
    </StandalonePage>
  );
}
