import type { ReactNode } from 'react';
import { DataNav } from '@/components/data/DataNav';

/** Every page of Data starts with its two pages: datasets and the connections they read from. */
export default async function DataLayout({ params, children }: { params: Promise<{ org: string }>; children: ReactNode }) {
  const { org } = await params;
  return (
    <div className="flex flex-col gap-8">
      <DataNav slug={org} />
      {children}
    </div>
  );
}
