import { getTranslations } from 'next-intl/server';
import { StandalonePage } from '@hakemli/ui';

/** The bare origin has nothing to show: reports open through their links (task P1A-12). */
export default async function Page() {
  const t = await getTranslations('home');
  return (
    <StandalonePage>
      <div className="flex flex-col gap-3">
        <h1 className="type-title text-ink">{t('lead')}</h1>
        <p className="max-w-[44ch] text-base text-muted">{t('body')}</p>
      </div>
    </StandalonePage>
  );
}
