'use client';

import Script from 'next/script';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

type TurnstileApi = {
  render(element: HTMLElement, options: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export type TurnstileHandle = { reset(): void };

/**
 * Cloudflare's check that a person, not a script, is asking for a code. It hands a one-use token to `onToken` (null
 * when there is none yet or it ran out); Supabase Auth verifies the token, we never do. `onToken` must keep its
 * identity between renders.
 */
export function Turnstile({ siteKey, locale, onToken, ref }: { siteKey: string; locale: string; onToken: (token: string | null) => void; ref?: Ref<TurnstileHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!ready || !box.current || !window.turnstile || widget.current) return;
    const api = window.turnstile;
    widget.current = api.render(box.current, {
      sitekey: siteKey,
      language: locale,
      theme: 'auto',
      size: 'flexible',
      callback: (token: string) => onToken(token),
      'expired-callback': () => onToken(null),
      'error-callback': () => onToken(null),
    });
    return () => {
      if (widget.current) api.remove(widget.current);
      widget.current = null;
    };
  }, [ready, siteKey, locale, onToken]);

  useImperativeHandle(
    ref,
    () => ({
      // A token works once: after every request the widget makes a new one.
      reset() {
        onToken(null);
        if (widget.current) window.turnstile?.reset(widget.current);
      },
    }),
    [onToken],
  );

  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setReady(true)} />
      <div ref={box} className="min-h-[4.0625rem]" />
    </>
  );
}
