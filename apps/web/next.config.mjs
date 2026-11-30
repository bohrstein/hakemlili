import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import createNextIntlPlugin from 'next-intl/plugin';

// Reads i18n/request.ts on every request: locale and messages (docs/engineering/conventions.md, "Text and i18n").
const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const here = resolve(fileURLToPath(import.meta.url), '..');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Workspace packages ship TypeScript source; Next compiles them (docs/architecture/decisions.md, D-015).
  transpilePackages: ['@hakemli/core', '@hakemli/ui', '@hakemli/forms', '@hakemli/db', '@hakemli/connectors'],
  // Linting runs once for the whole repository in `pnpm check`.
  eslint: { ignoreDuringBuilds: true },
  // A file outside apps/web (the agent skill) is read by `/api/skill`; tell Next to trace it into the deployment bundle.
  outputFileTracingRoot: resolve(here, '../..'),
  outputFileTracingIncludes: {
    '/api/skill': ['../../tools/cli/skill/hakemli/SKILL.md'],
  },
};

export default withNextIntl(nextConfig);
