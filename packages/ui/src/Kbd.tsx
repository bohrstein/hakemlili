import type { ReactNode } from 'react';

/**
 * A key cap. Styled by the `kbd` rule in theme.css, so a bare `<kbd>` in prose looks the same. It takes its colours
 * from the text around it and needs no variant for a dark, an ink or a marked background.
 */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={className}>{children}</kbd>;
}
