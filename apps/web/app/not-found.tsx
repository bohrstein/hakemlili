import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { EmptyState, StandalonePage, buttonClass } from '@hakemli/ui';

/** Also what a member sees for a page of another organization: we do not say whether it exists. */
export default async function NotFound() {
  const t = await getTranslations('notFound');
  return (
    <StandalonePage>
      <EmptyState
        heading={1}
        title={t('title')}
        body={t('body')}
        action={
          <Link href="/" className={buttonClass()}>
            {t('home')}
          </Link>
        }
      />
    </StandalonePage>
  );
}
