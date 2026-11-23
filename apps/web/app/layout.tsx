import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { PRODUCT_NAME } from '@hakemli/core';
import { COLORS } from '@hakemli/ui';
import { THEME_COOKIE, parseTheme } from '@/lib/theme';
import { geist, geistMono, newsreader } from './fonts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('meta');
  return {
    title: { default: PRODUCT_NAME, template: `%s · ${PRODUCT_NAME}` },
    description: t('description'),
    robots: { index: false, follow: false },
  };
}

// The browser's own chrome follows the theme: paper by day, the room by night.
export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: COLORS.canvas.light },
    { media: '(prefers-color-scheme: dark)', color: COLORS.canvas.dark },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  // The person's own choice of theme, if they made one: written here so the page is never painted in the other first.
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang={locale} data-theme={theme ?? undefined} className={`${geist.variable} ${newsreader.variable} ${geistMono.variable}`}>
      <body className="min-h-dvh">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
