import type { ReactNode } from 'react';
import { Brand } from './Brand';
import { cn } from './cn';

/**
 * A page that stands on its own, outside the console: sign-in, not found, an error, a placeholder. The mark sits at
 * the top left and the content in a narrow column, centred on a tall screen. With `media` (a photograph, passed in by
 * the app) the page splits on a wide screen: the column on the left, the picture filling the right. On a phone the
 * picture is a band above the column.
 */
export function StandalonePage({ media, footer, className, children }: { media?: ReactNode; footer?: ReactNode; className?: string; children: ReactNode }) {
  return (
    // One column that a long word cannot push wider than the screen; two on a wide screen when there is a picture.
    <div className={cn('grid min-h-dvh grid-cols-1 bg-canvas', media && 'lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]', className)}>
      <div className="flex min-h-0 flex-col px-5 py-6 sm:px-10 sm:py-8">
        <Brand />
        {/* On a phone the content starts under the mark, where the keyboard will not cover it; from there up it is centred. */}
        <main className="flex flex-1 flex-col justify-start py-10 sm:justify-center sm:py-12">
          <div className="w-full max-w-[26rem]">{children}</div>
        </main>
        {footer && <div className="text-[0.8125rem] text-muted">{footer}</div>}
      </div>
      {media && (
        <div className="order-first h-44 p-2 sm:h-56 lg:order-none lg:h-auto lg:p-3">
          <div className="relative size-full overflow-hidden rounded-2xl bg-fill">{media}</div>
        </div>
      )}
    </div>
  );
}
