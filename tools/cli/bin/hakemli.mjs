#!/usr/bin/env node
// Runs the TypeScript source through tsx, as the workspace's other tools do.
import { register } from 'tsx/esm/api';

register();
const { main } = await import('../src/main.ts');
process.exitCode = await main(process.argv.slice(2));
