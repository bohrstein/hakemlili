# Hakemli: Claude Code

@AGENTS.md

## Claude-specific

- When you spawn subagents, use the Sonnet model unless the user says otherwise.
- Start dev servers through `.claude/launch.json` entries (`web` on 3030, `share` on 3031) with the preview tools, not
  with a shell command.
- Database SQL that must run on a hosted Supabase project is the user's step: prepare the file and the exact
  instruction, do not look for a way to run it yourself.
- Keep this file short. Lasting project rules go into `AGENTS.md`; knowledge goes into `docs/`.
