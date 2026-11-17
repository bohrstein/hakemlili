import createNextIntlPlugin from 'next-intl/plugin';

// Reads i18n/request.ts on every request: locale and messages (docs/engineering/conventions.md, "Text and i18n").
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Workspace packages ship TypeScript source; Next compiles them (docs/architecture/decisions.md, D-015).
  transpilePackages: ['@hakemli/core', '@hakemli/ui', '@hakemli/forms', '@hakemli/db', '@hakemli/connectors'],
  // Linting runs once for the whole repository in `pnpm check`.
  eslint: { ignoreDuringBuilds: true },
};

export default withNextIntl(nextConfig);
