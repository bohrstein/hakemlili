import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { qualityQueue } from '@hakemli/db';
import { QualityQueue } from '@/components/ops/QualityQueue';
import { opsPath } from '@/lib/paths';
import { requireStaff } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ops.quality');
  return { title: t('title') };
}

/** The open quality flags (P1B-04): answers to a panel or link study that came too fast or always picked one side. */
export default async function OpsQuality() {
  await requireStaff(opsPath('kalite'));
  const flags = await qualityQueue(await serverSupabase());
  const t = await getTranslations('ops.quality');
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[72ch] text-sm text-muted">{t('lead')}</p>
      </header>
      <QualityQueue flags={flags} />
    </div>
  );
}
