import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { panelRequests } from '@hakemli/db';
import { PanelRequests } from '@/components/ops/PanelRequests';
import { opsPath } from '@/lib/paths';
import { requireStaff } from '@/lib/session';
import { serverSupabase } from '@/lib/supabase/server';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('ops.panels');
  return { title: t('title') };
}

/** The people waiting to join a panel that asks for approval (P1B-04). */
export default async function OpsPanelRequests() {
  await requireStaff(opsPath('paneller'));
  const requests = await panelRequests(await serverSupabase());
  const t = await getTranslations('ops.panels');
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="type-title text-ink">{t('title')}</h1>
        <p className="max-w-[72ch] text-sm text-muted">{t('lead')}</p>
      </header>
      <PanelRequests requests={requests} />
    </div>
  );
}
