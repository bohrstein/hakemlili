import tsconfigPaths from 'vite-tsconfig-paths';
import { testConfig } from '../../vitest.shared';

export default testConfig({ plugins: [tsconfigPaths()] });
