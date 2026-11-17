import { cn } from './cn';

/**
 * The brand's motif: a strip of frames, as on a contact sheet, with the chosen ones marked. It is what the product is,
 * in six squares: people look at outputs and mark them. Decoration only; a screen reader skips it.
 * `marked` are the positions that carry the marker; with none, the strip reads as "nothing here yet".
 */
export function FrameStrip({ frames = 5, marked = [], className }: { frames?: number; marked?: readonly number[]; className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex gap-1.5', className)}>
      {Array.from({ length: Math.max(1, frames) }, (_, i) => (
        <span
          key={i}
          className={cn('aspect-[4/3] w-9 rounded-[5px] border', marked.includes(i) ? 'border-on-mark/80 bg-mark' : 'border-dashed border-line-strong')}
        />
      ))}
    </span>
  );
}
