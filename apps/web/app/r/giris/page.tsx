import type { Metadata } from 'next';
import Image from 'next/image';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { StandalonePage } from '@hakemli/ui';
import { LoginForm } from '@/components/login/LoginForm';
import { reviewerPath, safeNext } from '@/lib/paths';
import { currentReviewer } from '@/lib/session';
import contactSheet from '../../../public/brand/contact-sheet.jpg';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reviewer.signIn');
  return { title: t('title') };
}

/**
 * The reviewer door (D-046): anyone opens an account here with a code, while reviewer sign-up is open. Someone with an
 * account goes on to the reviewer app; an anonymous session of a public test stays, to open one.
 */
export default async function ReviewerSignIn({ searchParams }: { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === 'string' ? params.next : null) ?? reviewerPath();
  const me = await currentReviewer().catch(() => null);
  if (me && !me.anonymous) redirect(next);
  // An anonymous session of a public test keeps its answers by taking an address, not by signing in afresh.
  const keep = me?.anonymous === true;

  return (
    <StandalonePage
      // The same contact sheet as the console's sign-in. Decoration, so it has no text alternative.
      media={<Image src={contactSheet} alt="" fill priority placeholder="blur" sizes="(min-width: 1024px) 55vw, 100vw" className="object-cover" />}
    >
      <LoginForm door="reviewer" keep={keep} next={next} unavailable={params.error === 'unavailable'} />
    </StandalonePage>
  );
}
