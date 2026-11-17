import { fileURLToPath } from 'node:url';
import tsconfigPaths from 'vite-tsconfig-paths';
import { testConfig } from '../../vitest.shared';

// `server-only` throws when it is loaded outside a server bundle; tests replace it with an empty module.
export default testConfig({
  plugins: [tsconfigPaths()],
  alias: { 'server-only': fileURLToPath(new URL('./test/server-only.ts', import.meta.url)) },
});
