import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Showcase } from './Showcase';

export const metadata: Metadata = { title: 'UI' };

/**
 * Every token and base component on one page, for looking at them while building. Development only: a production
 * build answers 404. Its text is English and written in place; it is a tool, not product UI.
 */
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Showcase />;
}
