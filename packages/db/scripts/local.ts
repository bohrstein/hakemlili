/**
 * pnpm local:migrate | local:org <slug> <name> <owner e-mail> | local:switches open|closed | local:staff <e-mail> |
 * local:seed — the local Supabase stack by hand
 * (docs/engineering/setup.md, "A local stack"). Both refuse any address that is not this machine: the hosted project
 * gets its migrations from a person, in the SQL editor (H-09).
 */
import pg from 'pg';
import { applyMigrations, listMigrations } from '../test/migrate';
import { assertLocal } from '../test/scratch';
import { seed } from './seed';

// The address and password `supabase start` prints for every local stack; ours listens on 55422 (supabase/config.toml).
const url = process.env.HAKEMLI_LOCAL_DATABASE_URL ?? 'postgresql://postgres:postgres@127.0.0.1:55422/postgres';
const [command, ...args] = process.argv.slice(2);

async function main(): Promise<void> {
  assertLocal(url);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    if (command === 'migrate') {
      await applyMigrations(client);
      console.log(`applied ${listMigrations().join(', ')}`);
    } else if (command === 'switches' && (args[0] === 'open' || args[0] === 'closed') && args.length === 1) {
      // Reviewer sign-up and public tests (D-046): open on a laptop, closed on the hosted project until the company.
      for (const key of ['reviewer_signup', 'public_tests']) await client.query(`select public.ops_setting_set($1, $2)`, [key, args[0]]);
      console.log(`reviewer sign-up and public tests are ${args[0]}`);
    } else if (command === 'staff' && args.length === 1) {
      // One of our own staff (P1B-04), for /ops. The address must already have an account: sign in once first.
      await client.query(`select public.ops_staff_add($1)`, args);
      console.log(`${args[0]} is one of our staff; /ops opens for them`);
    } else if (command === 'seed' && args.length === 0) {
      // The same made-up data on every laptop (docs/engineering/setup.md): an organization with studies, a panel of
      // reviewers, answers, earnings and flags. For an empty stack; the summary is what a person needs to start.
      console.log('seeding the organization demo');
      const summary = await seed(client);
      if (summary.already) {
        console.log('the organization demo exists already: nothing changed. To seed an empty stack instead, start one without the saved data (docs/engineering/setup.md)');
      } else {
        console.log('\nSign in at your web origin with any of these (the code arrives at the mail catcher, http://127.0.0.1:55424):');
        for (const { email, what } of summary.people) console.log(`  ${email.padEnd(34)} ${what}`);
        console.log('\nPanel codes, for /r/katil/<code> (shown once; only their hashes are stored):');
        for (const panel of summary.panels) console.log(`  ${panel.code}  ${panel.name} (${panel.mode})`);
        if (summary.link) console.log(`\nA study open to a link, for a visitor with no account: /t/${summary.link.token}`);
      }
    } else if (command === 'org' && args.length === 3) {
      const { rows } = await client.query(`select public.ops_org_create($1, $2, $3) as id`, args);
      console.log(`organization ${args[0]} is ${rows[0].id}; ${args[2]} becomes its owner by signing in`);
    } else {
      console.error('usage: local.ts migrate | org <slug> <name> <owner e-mail> | switches open|closed | staff <e-mail> | seed');
      process.exitCode = 2;
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
