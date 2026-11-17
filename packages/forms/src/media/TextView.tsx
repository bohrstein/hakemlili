'use client';

import { forwardRef, type ReactNode, type UIEventHandler } from 'react';
import Markdown from 'react-markdown';
import type { DiffPiece, TextFormat } from '@hakemli/core';
import { cn } from '@hakemli/ui';
import type { MediaLabels } from './types';

/**
 * Text as the reviewer reads it: plain, markdown or code. Markdown is rendered without raw HTML and without images,
 * so a judged text can neither run anything nor make the browser fetch an address it names. With `pieces`, the words
 * only this side of a pair has are highlighted (a neutral highlight: yellow means "chosen" and nothing else).
 */
export const TextView = forwardRef<HTMLDivElement, { text: string; format: TextFormat; pieces?: DiffPiece[]; labels: MediaLabels; onScroll?: UIEventHandler<HTMLDivElement>; className?: string }>(
  function TextView({ text, format, pieces, labels, onScroll, className }, ref) {
    const highlighted: ReactNode = pieces
      ? pieces.map((piece, index) =>
          piece.kind === 'only' ? (
            <mark key={index} className="rounded-sm bg-line-strong/60 text-ink" title={labels.onlyHere}>
              {piece.text}
            </mark>
          ) : (
            <span key={index}>{piece.text}</span>
          ),
        )
      : text;

    return (
      <div ref={ref} onScroll={onScroll} className={cn('h-full overflow-auto p-5 text-ink', className)}>
        {format === 'markdown' && !pieces ? (
          <div className="flex max-w-[68ch] flex-col gap-3 text-[0.9375rem] leading-relaxed">
            <Markdown
              skipHtml
              disallowedElements={['img']}
              components={{
                h1: ({ children }) => <h3 className="type-heading text-ink">{children}</h3>,
                h2: ({ children }) => <h4 className="text-base font-semibold text-ink">{children}</h4>,
                h3: ({ children }) => <h5 className="text-sm font-semibold text-ink">{children}</h5>,
                ul: ({ children }) => <ul className="flex list-disc flex-col gap-1 pl-5">{children}</ul>,
                ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1 pl-5">{children}</ol>,
                code: ({ children }) => <code className="rounded bg-fill px-1 font-mono text-[0.8125rem]">{children}</code>,
                pre: ({ children }) => <pre className="overflow-x-auto rounded-lg bg-fill p-3 font-mono text-[0.8125rem]">{children}</pre>,
                a: ({ children, href }) => (
                  <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
                    {children}
                  </a>
                ),
              }}
            >
              {text}
            </Markdown>
          </div>
        ) : format === 'code' ? (
          <pre className="font-mono text-[0.8125rem] leading-6 whitespace-pre [tab-size:2]">{highlighted}</pre>
        ) : (
          <p className="max-w-[68ch] text-[0.9375rem] leading-relaxed whitespace-pre-wrap">{highlighted}</p>
        )}
      </div>
    );
  },
);
