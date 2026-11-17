import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { StandalonePage } from '@hakemli/ui';
import { LoginForm } from '@/components/login/LoginForm';
import { safeNext } from '@/lib/paths';
import { currentUser } from '@/lib/session';
import contactSheet from '../../public/brand/contact-sheet.jpg';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login');
  return { title: t('title') };
}

/** Sign-in. Someone who is already signed in goes on to where they were heading. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === 'string' ? params.next : null);
  const me = await currentUser().catch(() => null);
  if (me) redirect(next ?? '/');

  return (
    <StandalonePage
      // A marked contact sheet: people looking at outputs and marking them. Decoration, so it has no text alternative.
      media={<Image src={contactSheet} alt="" fill priority placeholder="blur" sizes="(min-width: 1024px) 55vw, 100vw" className="object-cover" />}
    >
      <LoginForm next={next} unavailable={params.error === 'unavailable'} />
    </StandalonePage>
  );
}
