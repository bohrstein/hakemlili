'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@hakemli/ui';

/**
 * The pages of a console section, as links under the console's line: a view is an address. Drawn like tabs: a grey
 * track, and the page you are on lifted off it.
 */
export function SectionNav({ label, links }: { label: string; links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="inline-flex max-w-full gap-1 self-start overflow-x-auto overflow-y-hidden rounded-lg bg-fill p-1 [scrollbar-width:none]">
      {links.map((link) => {
        const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'inline-flex h-8 shrink-0 items-center rounded-md px-3.5 text-[0.8125rem] font-medium whitespace-nowrap transition-colors duration-100 focus-visible:-outline-offset-2 pointer-coarse:min-h-11',
              // The page you are on is a white sheet lifted off the grey track, as a tab is.
              current ? 'bg-surface text-ink shadow-raised' : 'text-muted hover:text-ink',
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
