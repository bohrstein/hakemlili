/** Vitest global setup: one prepared database for the whole run, its address handed to tests through `inject`. */
import type { TestProject } from 'vitest/node';
import { prepareDatabase } from './migrate';
import { assertLocal, scratchUrl, startScratch, stopScratch } from './scratch';

declare module 'vitest' {
  export interface ProvidedContext {
    dbUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const given = process.env.HAKEMLI_TEST_DATABASE_URL;
  if (given) {
    assertLocal(given);
    await prepareDatabase(given, { fresh: false });
    project.provide('dbUrl', given);
    return;
  }
  const { port, started } = await startScratch();
  const url = scratchUrl(port);
  await prepareDatabase(url, { fresh: true });
  project.provide('dbUrl', url);
  // A cluster that `pnpm db:up` started is left running; one that this run started is stopped again.
  return () => {
    if (started) stopScratch();
  };
}
