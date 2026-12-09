'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { markTutorialSeen } from '@hakemli/db';
import { Button } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

const STEPS = [
  { key: 'welcome', href: () => null, target: null },
  { key: 'data', href: (s: string) => orgPath(s, 'data', 'datasets'), target: '[data-tour="data"]' },
  { key: 'studies', href: (s: string) => orgPath(s, 'studies'), target: '[data-tour="studies"]' },
  { key: 'reports', href: (s: string) => orgPath(s, 'reports'), target: '[data-tour="reports"]' },
  { key: 'settings', href: (s: string) => orgPath(s, 'settings', 'members'), target: '[data-tour="settings"]' },
] as const;

export function ConsoleTutorial({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations('console.tutorial');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [dismissed, setDismissed] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const initialized = useRef(false);

  const tourParam = searchParams.get('tour');
  const stepIndex = tourParam !== null ? parseInt(tourParam, 10) : -1;

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (tourParam === null) {
      const p = new URLSearchParams(searchParams.toString());
      p.set('tour', '0');
      router.replace(`${pathname}?${p}`);
    }
    // Trigger overlay fade-in on first paint
    requestAnimationFrame(() => setOverlayVisible(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (stepIndex < 0) { setRect(null); return; }
    const target = STEPS[stepIndex]?.target ?? null;
    if (!target) { setRect(null); return; }
    const timer = setTimeout(() => {
      const el = document.querySelector(target);
      setRect(el ? el.getBoundingClientRect() : null);
    }, 150);
    return () => clearTimeout(timer);
  }, [stepIndex, pathname]);

  if (dismissed || stepIndex < 0 || stepIndex >= STEPS.length) return null;

  const step = STEPS[stepIndex]!;
  const isLast = stepIndex === STEPS.length - 1;
  const spotlight = rect
    ? { x: rect.left - 8, y: rect.top - 8, w: rect.width + 16, h: rect.height + 16 }
    : null;

  function goTo(idx: number) {
    const next = STEPS[idx]!;
    const href = next.href(orgSlug) ?? pathname;
    const p = new URLSearchParams(searchParams.toString());
    p.set('tour', String(idx));
    router.push(`${href}?${p}`);
  }

  function close() {
    setDismissed(true);
    const p = new URLSearchParams(searchParams.toString());
    p.delete('tour');
    router.replace(`${pathname}?${p}`);
    markTutorialSeen(browserSupabase()).catch(() => {});
  }

  return (
    <>
      {/* Karartma + spotlight maskesi */}
      <svg
        aria-hidden
        style={{
          position: 'fixed', inset: 0, width: '100%', height: '100%',
          zIndex: 40, pointerEvents: 'none',
          opacity: overlayVisible ? 1 : 0,
          transition: 'opacity 0.3s ease',
        }}
      >
        <defs>
          <mask id="tour-mask">
            <rect width="100%" height="100%" fill="white" />
            <rect
              x={spotlight?.x ?? 0}
              y={spotlight?.y ?? 0}
              width={spotlight?.w ?? 0}
              height={spotlight?.h ?? 0}
              rx="6"
              fill="black"
              style={{
                opacity: spotlight ? 1 : 0,
                transition: 'opacity 0.25s ease',
              }}
            />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0,0,0,0.55)" mask="url(#tour-mask)" />
      </svg>

      {/* Dış tıklama kapatır */}
      <div
        aria-hidden
        style={{ position: 'fixed', inset: 0, zIndex: 40 }}
        onClick={close}
      />

      {/* Tooltip — alt orta, içerik her adımda @starting-style ile canlanır */}
      <div
        key={stepIndex}
        role="dialog"
        aria-modal
        aria-label={t(`${step.key}.title`)}
        style={{ position: 'fixed', bottom: 24, left: '50%', zIndex: 50 }}
        className="w-80 -translate-x-1/2 rounded-lg bg-surface p-4 shadow-overlay transition-[opacity,translate] duration-200 ease-out starting:translate-y-2 starting:opacity-0"
      >
        <p className="mb-1 text-xs font-medium text-muted">
          {t('progress', { step: stepIndex + 1, total: STEPS.length })}
        </p>
        <h2 className="mb-2 text-sm font-semibold">{t(`${step.key}.title`)}</h2>
        <p className="mb-4 text-sm text-secondary">{t(`${step.key}.body`)}</p>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            {t('skip')}
          </Button>
          <span className="flex-1" />
          {stepIndex > 0 && (
            <Button variant="secondary" size="sm" onClick={() => goTo(stepIndex - 1)}>
              {t('back')}
            </Button>
          )}
          {isLast ? (
            <Button variant="primary" size="sm" onClick={close}>
              {t('start')}
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => goTo(stepIndex + 1)}>
              {t('next')}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
