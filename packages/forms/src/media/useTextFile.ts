'use client';

import { useEffect, useState } from 'react';

/** Larger text belongs in a file viewer, not on the desk. */
export const MAX_TEXT_BYTES = 1_000_000;

export type TextFile = { status: 'idle' | 'loading' | 'ready' | 'failed'; text: string };

/**
 * Reads a text part stored as a file. The browser fetches it from the customer's bucket through the media route's
 * redirect, so this is what proves the bucket's CORS rule (docs/architecture/bucket-access.md).
 */
export function useTextFile(src: string | undefined): TextFile {
  const [file, setFile] = useState<TextFile>({ status: src ? 'loading' : 'idle', text: '' });
  useEffect(() => {
    if (!src) return;
    const controller = new AbortController();
    setFile({ status: 'loading', text: '' });
    (async () => {
      const response = await fetch(src, { signal: controller.signal });
      if (!response.ok) throw new Error('status');
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength > MAX_TEXT_BYTES) throw new Error('size');
      setFile({ status: 'ready', text: new TextDecoder('utf-8').decode(bytes) });
    })().catch(() => {
      if (!controller.signal.aborted) setFile({ status: 'failed', text: '' });
    });
    return () => controller.abort();
  }, [src]);
  return file;
}
