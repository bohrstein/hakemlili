'use client';

import { createContext, useCallback, useContext, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';
import { Kbd } from './Kbd';
import { tabAfterKey } from './tabsKeys';

type TabsState = { value: string; select: (value: string) => void; baseId: string };

const TabsContext = createContext<TabsState | null>(null);

function useTabs(): TabsState {
  const state = useContext(TabsContext);
  if (!state) throw new Error('TabList, Tab and TabPanel belong inside <Tabs>.');
  return state;
}

/**
 * Tabs that follow the keyboard: arrows move and select, Home and End jump. Pass `value` and `onValueChange` to keep
 * the open tab in the URL (a view is a link), or `defaultValue` to let the component remember it.
 */
export function Tabs({ value, defaultValue = '', onValueChange, className, children }: { value?: string; defaultValue?: string; onValueChange?: (value: string) => void; className?: string; children: ReactNode }) {
  const [remembered, setRemembered] = useState(defaultValue);
  const baseId = useId();
  const current = value ?? remembered;
  const select = useCallback(
    (next: string) => {
      if (value === undefined) setRemembered(next);
      onValueChange?.(next);
    },
    [value, onValueChange],
  );
  const state = useMemo(() => ({ value: current, select, baseId }), [current, select, baseId]);
  return (
    <TabsContext.Provider value={state}>
      {/* May shrink inside a row: the list then scrolls sideways instead of pushing the page wider. */}
      <div className={cn('min-w-0 max-w-full', className)}>{children}</div>
    </TabsContext.Provider>
  );
}

export function TabList({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  const { value, select } = useTabs();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)')];
    const focused = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]')?.dataset.value ?? value;
    const next = tabAfterKey(tabs.map((tab) => tab.dataset.value ?? ''), focused, event.key);
    if (next === null) return;
    event.preventDefault();
    select(next);
    tabs.find((tab) => tab.dataset.value === next)?.focus();
  }

  return (
    // The baseline is drawn inside the list, not as a border: a list that scrolls sideways would otherwise get a
    // vertical scrollbar from anything that sticks out of it.
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={cn('flex gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] shadow-[inset_0_-1px_0_var(--hk-line)]', className)}
    >
      {children}
    </div>
  );
}

export function Tab({ value, kbd, disabled, className, children }: { value: string; kbd?: string; disabled?: boolean; className?: string; children: ReactNode }) {
  const tabs = useTabs();
  const selected = tabs.value === value;
  return (
    <button
      type="button"
      role="tab"
      id={`${tabs.baseId}-tab-${value}`}
      data-value={value}
      aria-selected={selected}
      aria-controls={selected ? `${tabs.baseId}-panel-${value}` : undefined}
      aria-keyshortcuts={kbd}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={() => tabs.select(value)}
      className={cn(
        // The list scrolls sideways and would cut a ring drawn outside the tab, so the ring sits inside.
        'group relative inline-flex h-10 shrink-0 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap transition-colors duration-100',
        'focus-visible:-outline-offset-2 focus-visible:shadow-none disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-11',
        selected ? 'font-medium text-ink' : 'text-muted hover:text-ink',
        className,
      )}
    >
      {children}
      {kbd && (
        <span aria-hidden className="inline-flex">
          <Kbd>{kbd}</Kbd>
        </span>
      )}
      {/* The marker: drawn under the tab you are on, and it sweeps in from the left when you arrive. */}
      <span
        aria-hidden
        className={cn(
          'absolute inset-x-3 bottom-0 h-[3px] origin-left rounded-full bg-mark transition-transform duration-200 ease-out',
          selected ? 'scale-x-100' : 'scale-x-0',
        )}
      />
    </button>
  );
}

export function TabPanel({ value, className, children }: { value: string; className?: string; children: ReactNode }) {
  const tabs = useTabs();
  if (tabs.value !== value) return null;
  return (
    <div role="tabpanel" id={`${tabs.baseId}-panel-${value}`} aria-labelledby={`${tabs.baseId}-tab-${value}`} tabIndex={0} className={className}>
      {children}
    </div>
  );
}
