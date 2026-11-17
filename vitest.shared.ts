import { defineConfig, type ViteUserConfig } from 'vitest/config';

/**
 * One test setup for every package and app (docs/engineering/testing.md).
 * `pnpm test` runs the gate: `__tests__/*.test.ts`. `pnpm test:local` runs only `*.local.test.ts`, which need real
 * cloud resources and are never part of the gate.
 */
const local = process.env.HAKEMLI_LOCAL_TESTS === '1';

interface Options {
  /** Allow an empty gate. Only for a package that has no tests yet, and only until its first test lands. */
  passWithNoTests?: boolean;
  alias?: Record<string, string>;
  plugins?: ViteUserConfig['plugins'];
  /** Extra Vitest options for one package, for example a global setup. The include and exclude patterns stay shared. */
  test?: Pick<NonNullable<ViteUserConfig['test']>, 'globalSetup' | 'fileParallelism' | 'testTimeout' | 'hookTimeout'>;
}

export function testConfig({ passWithNoTests = false, alias = {}, plugins = [], test = {} }: Options = {}) {
  return defineConfig({
    plugins,
    resolve: { alias },
    test: {
      ...test,
      environment: 'node',
      include: local ? ['**/__tests__/**/*.local.test.{ts,tsx}'] : ['**/__tests__/**/*.test.{ts,tsx}'],
      exclude: ['**/node_modules/**', '**/.next/**', '**/dist/**', ...(local ? [] : ['**/*.local.test.{ts,tsx}'])],
      // A package may have no local tests at all.
      passWithNoTests: local || passWithNoTests,
    },
  });
}
