import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every route handler of the app, and how it meets docs/architecture/security.md ("Checklist for a change"). A new
 * route fails this test until it is added here, which is the moment to look at it.
 */
const ROUTES: Record<string, { methods: string[]; ownPagesOnly: boolean; note: string }> = {
  'auth/complete': { methods: ['GET'], ownPagesOnly: false, note: 'the sign-in form redirects here; claiming invitations is idempotent and is what signing in does anyway' },
  'auth/signout': { methods: ['POST'], ownPagesOnly: true, note: 'a form post' },
  'api/media': { methods: ['GET'], ownPagesOnly: false, note: 'an <img>, <video> or <audio> source; reads only' },
  'api/media/sign': { methods: ['POST'], ownPagesOnly: false, note: 'reads only; another site cannot read the answer, and the session cookie is not sent cross-site' },
  'api/connections/[id]/check': { methods: ['POST'], ownPagesOnly: true, note: 'uses our credentials and stores a result' },
  'api/datasets/[id]/imports': { methods: ['POST'], ownPagesOnly: true, note: 'opens an import with our credentials' },
  'api/imports/[id]/step': { methods: ['POST'], ownPagesOnly: true, note: 'reads the bucket with our credentials and writes items' },
  'api/reports': { methods: ['POST'], ownPagesOnly: true, note: 'seals a report with the vault key and publishes it' },
  'api/reports/[id]/links': { methods: ['POST'], ownPagesOnly: true, note: 'makes a link\'s secret and shows it once' },
  'api/studies/[id]/snapshot': { methods: ['POST'], ownPagesOnly: true, note: 'freezes a results view and seals it with the vault key' },
  // The key API (D-044): its credential is a key in a header, which another site cannot make a browser send. It reads no cookie.
  'api/v1/whoami': { methods: ['GET'], ownPagesOnly: false, note: 'answers only to a key in the authorization header' },
  'api/v1/rpc/[fn]': { methods: ['POST'], ownPagesOnly: false, note: 'answers only to a key in the authorization header; no session is read' },
  // Serves the agent skill file as a download: public documentation, no session, no secret.
  'api/skill': { methods: ['GET'], ownPagesOnly: false, note: 'serves the agent SKILL.md as a download; no secrets, no session' },
};

const APP = join(__dirname, '..');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') return [];
    if (statSync(path).isDirectory()) return routeFiles(path);
    return name === 'route.ts' ? [path] : [];
  });
}

const routes = routeFiles(APP).map((path) => ({ route: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));

describe('the route handlers', () => {
  it('are the ones listed here, each with the methods it says', () => {
    expect(routes.map(({ route }) => route).sort()).toEqual(Object.keys(ROUTES).sort());
    for (const { route, source } of routes) {
      const methods = [...source.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1]);
      expect(methods, route).toEqual(ROUTES[route]?.methods);
    }
  });

  it('refuse a request from another site before doing anything, where they act with our credentials or end a session', () => {
    for (const { route, source } of routes) {
      const checks = /if \(!fromOurOwnPage\(request\.headers, request\.nextUrl\.origin\)\) return/.test(source);
      expect(checks, route).toBe(ROUTES[route]?.ownPagesOnly);
    }
  });

  it('of the key API read no session: a cookie a browser sends along never stands in for a key', () => {
    const keyRoutes = routes.filter(({ route }) => route.startsWith('api/v1/'));
    expect(keyRoutes.length).toBe(2);
    for (const { route, source } of keyRoutes) {
      expect(source, route).toContain('apiDeps()');
      expect(source, route).not.toMatch(/serverSupabase|cookies\(|Deps\(\)(?<!apiDeps\(\))/);
    }
    const deps = readFileSync(join(APP, '..', 'lib', 'routeDeps.ts'), 'utf8');
    const body = deps.slice(deps.indexOf('export function apiDeps'));
    expect(body).toContain('persistSession: false');
    expect(body).not.toMatch(/session\(\)|serverSupabase/);
  });

  it('are dynamic or redirect at once, so no answer about a person is ever cached at build time', () => {
    for (const { route, source } of routes.filter(({ route }) => route.startsWith('api/'))) {
      expect(source, route).toContain("export const dynamic = 'force-dynamic';");
    }
  });
});

/**
 * Every console page of an organization and the least role it lets in (docs/product/surfaces.md, "Roles in a company").
 * The layout already turns away a non-member; each page asks again with its own role, so a page moved out of the layout
 * stays closed. A page that only redirects reads nothing. A new page fails this test until it is added here.
 */
const CONSOLE_PAGES: Record<string, { min: 'viewer' | 'editor' | 'admin' | 'owner' | 'redirect' }> = {
  'c/[org]': { min: 'redirect' },
  'c/[org]/data': { min: 'redirect' },
  'c/[org]/data/connections': { min: 'viewer' },
  'c/[org]/data/connections/[id]': { min: 'viewer' },
  'c/[org]/data/datasets': { min: 'viewer' },
  'c/[org]/data/datasets/[id]': { min: 'viewer' },
  'c/[org]/settings': { min: 'redirect' },
  'c/[org]/settings/members': { min: 'viewer' },
  // Keys are an owner's and an admin's to manage (D-044).
  'c/[org]/settings/keys': { min: 'admin' },
  // A draft opens in the editor only for editors and up; anyone else sees what the study is.
  'c/[org]/studies': { min: 'viewer' },
  'c/[org]/studies/new': { min: 'editor' },
  'c/[org]/studies/[id]': { min: 'viewer' },
  'c/[org]/reports': { min: 'viewer' },
  // A panel's people are codes to everyone (D-046); editors make panels and codes, as the database says.
  'c/[org]/panel': { min: 'viewer' },
  'c/[org]/panel/[id]': { min: 'viewer' },
  // A study opens on its results; the old address only redirects there.
  'c/[org]/studies/[id]/results': { min: 'redirect' },
  'c/[org]/studies/[id]/details': { min: 'viewer' },
};

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === '__tests__') return [];
    if (statSync(path).isDirectory()) return pageFiles(path);
    return name === 'page.tsx' ? [path] : [];
  });
}

const consolePages = pageFiles(join(APP, 'c')).map((path) => ({ page: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));

describe('the console pages', () => {
  it('are the ones listed here', () => {
    expect(consolePages.map(({ page }) => page).sort()).toEqual(Object.keys(CONSOLE_PAGES).sort());
  });

  it('each ask for the organization with the role they say, or only redirect', () => {
    for (const { page, source } of consolePages) {
      const min = CONSOLE_PAGES[page]?.min;
      if (min === 'redirect') {
        expect(source, page).toMatch(/\bredirect\(/);
        expect(source, page).not.toMatch(/@hakemli\/db/);
        continue;
      }
      const call = /requireOrg\(slug, \{([^}]*)\}/.exec(source)?.[1];
      expect(call, page).toBeDefined();
      const asked = /min: '(\w+)'/.exec(call ?? '')?.[1] ?? 'viewer';
      expect(asked, page).toBe(min);
    }
  });
});

/**
 * Every page of a study's desk (docs/product/surfaces.md: `/d/[study]/...`). Who may take a study is the database's to
 * say, through the `desk_*` functions, which never send a variant or a hidden field: the desk's pages and components
 * read nothing else, so a console function cannot leak into the room.
 */
const DESK_PAGES = ['d/[study]', 'd/[study]/g/[n]', 'd/[study]/q'];
const DESK_READS = ['DbError', 'claimGroup', 'deskBoard', 'deskQueue', 'releaseGroup', 'submitAnswers', 'undoAnswer', 'DeskBoard', 'DeskGroup', 'DeskQueueTask', 'DeskPart'];

const deskPages = pageFiles(join(APP, 'd')).map((path) => ({ page: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));
function sourceFiles(dir: string): { file: string; source: string }[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [{ file: relative(APP, path), source: readFileSync(path, 'utf8') }] : [];
  });
}
const deskSources = [join(APP, 'd'), join(APP, '..', 'components', 'desk')].flatMap(sourceFiles);

describe('the desk pages', () => {
  it('are the ones listed here, and each asks for a signed-in person', () => {
    expect(deskPages.map(({ page }) => page).sort()).toEqual([...DESK_PAGES].sort());
    for (const { page, source } of deskPages) expect(source, page).toMatch(/requireUser\(/);
  });

  it('read through the desk functions only', () => {
    for (const { file, source } of deskSources) {
      for (const match of source.matchAll(/import (?:type )?\{([^}]*)\} from '@hakemli\/db'/g)) {
        const names = (match[1] ?? '').split(',').map((name) => name.trim().replace(/^type /, '')).filter(Boolean);
        for (const name of names) expect(DESK_READS, `${file}: ${name}`).toContain(name);
      }
    }
  });
});

/**
 * Every page of the reviewer app (D-046, docs/product/surfaces.md: `/r/...`). Its door is public; every other page asks
 * for a person with an account itself, so a page moved out of the layout stays closed. A reviewer is no member: the
 * reviewer app reads through the `reviewer_*` wrappers only, never a console function.
 */
const REVIEWER_PAGES: Record<string, 'door' | 'account'> = {
  'r/giris': 'door',
  'r/(app)': 'account',
  'r/(app)/basla': 'account',
  'r/(app)/kazanc': 'account',
  'r/(app)/katil/[code]': 'account',
  'r/(app)/profil': 'account',
};
const REVIEWER_READS = [
  'DbError',
  'reviewerWhoami',
  'ReviewerMe',
  'reviewerProfile',
  'ReviewerProfile',
  'saveProfile',
  'acceptConsent',
  'withdrawConsent',
  'requestDeletion',
  'joinPanel',
  'JoinedPanel',
  'myPanels',
  'reviewerTasks',
  'reviewerEarnings',
];

const reviewerPages = pageFiles(join(APP, 'r')).map((path) => ({ page: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));
const reviewerSources = [join(APP, 'r'), join(APP, '..', 'components', 'reviewer')].flatMap(sourceFiles);

describe('the reviewer pages', () => {
  it('are the ones listed here; the door needs no session and every other page asks for an account', () => {
    expect(reviewerPages.map(({ page }) => page).sort()).toEqual(Object.keys(REVIEWER_PAGES).sort());
    for (const { page, source } of reviewerPages) {
      if (REVIEWER_PAGES[page] === 'door') expect(source, page).not.toMatch(/require(User|Reviewer|Org)\(/);
      else expect(source, page).toMatch(/requireReviewer\(/);
    }
  });

  it('read through the reviewer functions only', () => {
    for (const { file, source } of reviewerSources) {
      expect(source, file).not.toMatch(/requireOrg\(|serverSupabase\(\)\.rpc\('console_/);
      for (const match of source.matchAll(/import (?:type )?\{([^}]*)\} from '@hakemli\/db'/g)) {
        const names = (match[1] ?? '').split(',').map((name) => name.trim().replace(/^type /, '')).filter(Boolean);
        for (const name of names) expect(REVIEWER_READS, `${file}: ${name}`).toContain(name);
      }
    }
  });
});

/**
 * A study's public link (D-046): `/t/<token>` needs no session and asks for none, so a visitor without an account gets
 * in. It reads only what a link opens: the peek, the opening and an anonymous visitor's traits.
 */
const PUBLIC_TEST_PAGES = ['t/[token]'];
const PUBLIC_TEST_READS = ['DbError', 'peekLink', 'openLink', 'setLinkTraits', 'LinkPeek'];

describe('the public test pages', () => {
  it('are the ones listed here, and none asks for a session or an organization', () => {
    const pages = pageFiles(join(APP, 't')).map((path) => ({ page: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));
    expect(pages.map(({ page }) => page).sort()).toEqual([...PUBLIC_TEST_PAGES].sort());
    for (const { page, source } of pages) expect(source, page).not.toMatch(/require(User|Reviewer|Org)\(/);
  });

  it('read through the link functions only', () => {
    for (const { file, source } of [join(APP, 't'), join(APP, '..', 'components', 'public')].flatMap(sourceFiles)) {
      for (const match of source.matchAll(/import (?:type )?\{([^}]*)\} from '@hakemli\/db'/g)) {
        const names = (match[1] ?? '').split(',').map((name) => name.trim().replace(/^type /, '')).filter(Boolean);
        for (const name of names) expect(PUBLIC_TEST_READS, `${file}: ${name}`).toContain(name);
      }
    }
  });
});

/**
 * Our own staff's screens (P1B-04): every page asks for one of our staff itself, so a page moved out of the layout stays
 * closed, and reads through the staff functions only, never a console or reviewer function.
 */
const OPS_PAGES = ['ops', 'ops/kalite', 'ops/paneller'];
const OPS_READS = ['DbError', 'qualityQueue', 'decideFlag', 'QualityFlag', 'panelRequests', 'decidePanelRequest', 'PanelRequest'];

describe('the staff pages', () => {
  const pages = pageFiles(join(APP, 'ops')).map((path) => ({ page: relative(APP, path).split(sep).slice(0, -1).join('/'), source: readFileSync(path, 'utf8') }));

  it('are the ones listed here; each asks for our staff, or only redirects', () => {
    expect(pages.map(({ page }) => page).sort()).toEqual([...OPS_PAGES].sort());
    const layout = readFileSync(join(APP, 'ops', 'layout.tsx'), 'utf8');
    expect(layout).toMatch(/requireStaff\(/);
    for (const { page, source } of pages) {
      if (/@hakemli\/db/.test(source)) expect(source, page).toMatch(/requireStaff\(/);
      else expect(source, page).toMatch(/redirect\(opsPath\(/);
    }
  });

  it('read through the staff functions only', () => {
    for (const { file, source } of [join(APP, 'ops'), join(APP, '..', 'components', 'ops')].flatMap(sourceFiles)) {
      expect(source, file).not.toMatch(/requireOrg\(|requireReviewer\(|\.rpc\('(console|reviewer)_/);
      for (const match of source.matchAll(/import (?:type )?\{([^}]*)\} from '@hakemli\/db'/g)) {
        const names = (match[1] ?? '').split(',').map((name) => name.trim().replace(/^type /, '')).filter(Boolean);
        for (const name of names) expect(OPS_READS, `${file}: ${name}`).toContain(name);
      }
    }
  });
});
