import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FormsGallery } from './FormsGallery';

export const metadata: Metadata = { title: 'Desk forms' };

/** Every preset on the real desk, in preview mode. Development only: a production build answers 404, like /dev/ui. */
export default function Page() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <FormsGallery />;
}
