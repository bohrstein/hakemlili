/** pnpm db:up | db:down | db:reset | db:url — the scratch database by hand. */
import { prepareDatabase } from '../test/migrate';
import { removeScratch, scratchUrl, startScratch } from '../test/scratch';

const command = process.argv[2];

async function main(): Promise<void> {
  if (command === 'down') {
    removeScratch();
    console.log('scratch database removed');
    return;
  }
  if (command !== 'up' && command !== 'reset' && command !== 'url') {
    console.error('usage: db.ts up | down | reset | url');
    process.exitCode = 2;
    return;
  }
  const { port, started } = await startScratch();
  const url = scratchUrl(port);
  if (command !== 'url' || started) await prepareDatabase(url, { fresh: true });
  console.log(url);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
