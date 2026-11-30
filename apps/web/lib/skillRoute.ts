/**
 * Serves the agent skill file (`tools/cli/skill/hakemli/SKILL.md`) as a download, for a person on Settings > API keys to
 * give to their coding agent. No session, no key, no secret: the file is public documentation and already ships with the
 * repository. A rate limit per address keeps it cheap.
 */
import type { RateLimiter } from '@hakemli/core';

export type SkillDeps = {
  /** Reads the skill file from disk. The real deps point at `tools/cli/skill/hakemli/SKILL.md`. */
  read(): Promise<string>;
  limiter: RateLimiter;
  now(): number;
};

export type SkillRequest = { caller: string | null };

const headers = (extra: Record<string, string> = {}) => ({ 'cache-control': 'public, max-age=300', ...extra });

export async function serveSkill(request: SkillRequest, deps: SkillDeps): Promise<Response> {
  if (!deps.limiter.take(request.caller ?? 'unknown', deps.now())) {
    return new Response(JSON.stringify({ error: 'too_often' }), { status: 429, headers: headers({ 'content-type': 'application/json' }) });
  }
  let body: string;
  try {
    body = await deps.read();
  } catch {
    return new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, headers: headers({ 'content-type': 'application/json' }) });
  }
  return new Response(body, {
    status: 200,
    headers: headers({
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': 'attachment; filename="hakemli-skill.md"',
    }),
  });
}
