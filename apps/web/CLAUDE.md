@AGENTS.md

## Claude-specific

- Start the dev server with `preview_start` and the `web` entry of this repository's `.claude/launch.json`. A session
  that was opened in another folder resolves `preview_start` against that folder's launch file and may start somebody
  else's app on a nearby port. Check the page that opens is Hakemli's; if it is not, stop that server and run
  `pnpm --filter @hakemli/web dev` in a Terminal tab instead (Node 22 first on the `PATH`).
- To look at a screen with data in it, run `pnpm local:seed` on a stack with no `demo` organization and sign in with one
  of the addresses it prints (the code is in the mail catcher). The local stack has no passwords to type.
