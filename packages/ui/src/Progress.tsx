import { cn } from './cn';

/**
 * How far along something is. The done part is the marker: yellow is "where you are". On paper the yellow is close to
 * the track, so always show the numbers beside the bar, in mono; `label` names the bar for a screen reader.
 */
export function Progress({ value, max, label, className }: { value: number; max: number; label: string; className?: string }) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(Math.max(0, value), Math.max(0, max))}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-fill', className)}
    >
      <div className="h-full rounded-full bg-mark transition-[width] duration-300" style={{ width: `${share * 100}%` }} />
    </div>
  );
}
