import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every route handler of the share app, and how it meets docs/architecture/security.md ("Checklist for a change"). A
 * new route fails this test until it is added here. The share routes answer visitors holding a link: no session, no
 * credentials of ours acting for someone, so no own-page check; each is dynamic and goes through `lib/share.ts`.
 */
const ROUTES: Record<string, { methods: string[]; note: string }> = {
  'r/[token]': { methods: ['GET'], note: 'the report a live link opens; the visitor budget, then the database' },
  'r/[token]/m/[...key]': { methods: ['GET'], note: 'one listed object of the report; the visitor and link budgets, then the database and the connector' },
};

const APP = join(__dirname, '..');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : routeFiles(path);
    return name === 'route.ts' ? [path] : [];
  });
}

const routes = routeFiles(APP).map((path) => ({ route: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));

describe('the share routes', () => {
  it('are the ones listed here, each with the methods it says', () => {
    expect(routes.map(({ route }) => route).sort()).toEqual(Object.keys(ROUTES).sort());
    for (const { route, source } of routes) {
      const methods = [...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]);
      expect(methods, route).toEqual(ROUTES[route]?.methods);
    }
  });

  it('are dynamic and answer only through the share functions', () => {
    for (const { route, source } of routes) {
      expect(source, route).toContain("export const dynamic = 'force-dynamic';");
      expect(source, route).toMatch(/from '@\/lib\/share'/);
      expect(source, route).not.toMatch(/@hakemli\/db/);
    }
  });
});
