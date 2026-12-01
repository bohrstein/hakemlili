'use client';

import { Button } from './Button';
import { cn } from './cn';

/**
 * A command or a file to copy, as it will be pasted: mono, one line per line, scrolling sideways rather than wrapping.
 * `label` names the block for a screen reader; `onCopied` lets the page confirm the copy in its own words.
 */
export function CodeBlock({ code, label, copyLabel, onCopied, className }: { code: string; label: string; copyLabel: string; onCopied?: () => void; className?: string }) {
  return (
    // The button sits beside the code, not over it: a long line scrolls under nothing.
    <div className={cn('flex min-w-0 items-start rounded-(--hk-radius-panel) border border-line bg-fill', className)}>
      <pre role="region" aria-label={label} tabIndex={0} className="min-w-0 flex-1 overflow-x-auto py-3.5 pl-4 font-mono text-[0.8125rem] leading-relaxed text-ink focus-visible:-outline-offset-2 focus-visible:shadow-none">
        <code>{code}</code>
      </pre>
      <div className="shrink-0 p-2">
        <Button
          size="sm"
          onClick={(event) => {
            const pre = event.currentTarget.parentElement?.previousElementSibling;
            navigator.clipboard.writeText(code).then(
              () => onCopied?.(),
              // No clipboard (no permission, an old browser): leave the text selected for the person to copy.
              () => {
                if (pre) window.getSelection()?.selectAllChildren(pre);
              },
            );
          }}
        >
          {copyLabel}
        </Button>
      </div>
    </div>
  );
}
