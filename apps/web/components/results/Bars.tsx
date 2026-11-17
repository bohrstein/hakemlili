import type { ReactNode } from 'react';

export type Bar = { key: string; name: ReactNode; share: number; text: ReactNode };

/**
 * Horizontal bars for options, labels or scale values: a label, an ink bar as long as the share, the share. A bar opens
 * the answers behind it.
 */
export function Bars({ bars, label, pickLabel, onPick }: { bars: readonly Bar[]; label: string; pickLabel: (key: string) => string; onPick: (key: string) => void }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {bars.map((bar) => (
        <li key={bar.key}>
          <button
            type="button"
            onClick={() => onPick(bar.key)}
            aria-label={pickLabel(bar.key)}
            className="grid w-full grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 rounded-md px-1.5 py-1.5 text-left text-sm hover:bg-fill sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
          >
            <span className="truncate text-ink">{bar.name}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-fill">
              <span className="block h-full rounded-full bg-ink" style={{ width: `${Math.max(bar.share > 0 ? 1 : 0, bar.share * 100)}%` }} />
            </span>
            <span className="font-mono text-[0.8125rem] text-ink tabular-nums">{bar.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
