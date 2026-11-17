import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Gallery } from './Gallery';

export const metadata: Metadata = { title: 'Desk media' };

/**
 * The desk's media viewers with sample files, for checking them while building. Development only: a production build
 * answers 404, like /dev/ui.
 */
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <Gallery />;
}
