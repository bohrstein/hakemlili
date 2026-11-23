import type { ReactNode } from 'react';
import { ConsoleProviders } from '@/components/console/Providers';
import { ReviewerFrame } from '@/components/reviewer/ReviewerFrame';
import { reviewerPath } from '@/lib/paths';
import { requireReviewer } from '@/lib/session';

/** Every page of the reviewer app but its door: a person with an account, in the reviewer frame (D-046). */
export default async function ReviewerLayout({ children }: { children: ReactNode }) {
  const me = await requireReviewer(reviewerPath());
  return (
    <ConsoleProviders>
      <ReviewerFrame email={me.email} member={me.member}>
        {children}
      </ReviewerFrame>
    </ConsoleProviders>
  );
}
