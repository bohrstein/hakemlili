import { fileURLToPath } from 'node:url';
import tsconfigPaths from 'vite-tsconfig-paths';
import { mergeConfig } from 'vitest/config';
import { testConfig } from '../../vitest.shared';

// `server-only` throws when it is loaded outside a server bundle; tests replace it with an empty module.
// The app's tsconfig keeps JSX for Next, so markup tests ask esbuild for the automatic runtime.
export default mergeConfig(
  testConfig({
    plugins: [tsconfigPaths()],
    alias: { 'server-only': fileURLToPath(new URL('./test/server-only.ts', import.meta.url)) },
  }),
  { esbuild: { jsx: 'automatic' } },
);
