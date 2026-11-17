'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@hakemli/ui';

/**
 * The pages of a console section, as links under the console's line: a view is an address. Drawn like tabs, with the
 * marker under the page you are on.
 */
export function SectionNav({ label, links }: { label: string; links: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] shadow-[inset_0_-1px_0_var(--hk-line)]">
      {links.map((link) => {
        const current = pathname === link.href || pathname.startsWith(`${link.href}/`);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'relative inline-flex h-10 shrink-0 items-center rounded-md px-3 text-sm whitespace-nowrap transition-colors duration-100 focus-visible:-outline-offset-2 focus-visible:shadow-none pointer-coarse:min-h-11',
              current ? 'font-medium text-ink' : 'text-muted hover:text-ink',
            )}
          >
            {link.label}
            <span aria-hidden className={cn('absolute inset-x-3 bottom-0 h-[3px] origin-left rounded-full bg-mark transition-transform duration-200 ease-out', current ? 'scale-x-100' : 'scale-x-0')} />
          </Link>
        );
      })}
    </nav>
  );
}
