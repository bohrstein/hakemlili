import { getTranslations } from 'next-intl/server';
import { EmptyState, StandalonePage } from '@hakemli/ui';

/** One answer for a wrong, expired and revoked link alike: the page does not say which. */
export default async function NotFound() {
  const t = await getTranslations('notFound');
  return (
    <StandalonePage>
      <EmptyState heading={1} title={t('title')} body={t('body')} />
    </StandalonePage>
  );
}
