import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { NextRequest } from 'next/server';
import { skillLimiter } from '@/lib/bucket';
import { serveSkill } from '@/lib/skillRoute';

export const dynamic = 'force-dynamic';

// The repository ships the file; `outputFileTracingIncludes` in next.config.mjs keeps it in the deployment bundle too.
const SKILL_PATH = resolve(process.cwd(), '../../tools/cli/skill/hakemli/SKILL.md');

/** Downloads the agent skill file as `hakemli-skill.md`. No session, no key: public documentation (D-044). */
export async function GET(request: NextRequest) {
  return serveSkill(
    { caller: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || null },
    { read: () => readFile(SKILL_PATH, 'utf8'), limiter: skillLimiter, now: () => Date.now() },
  );
}
