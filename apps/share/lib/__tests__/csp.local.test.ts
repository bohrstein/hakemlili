import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inlineScriptHashes } from '@hakemli/core/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { reportCsp } from '../csp';

/**
 * The report policy in a real browser (D-008): a script an uploaded report carries runs, but cannot read the cookies or
 * the storage of the share origin, cannot call anywhere, and still shows a picture from the share origin's media path.
 * Headless Chrome loads a page from a local server; the page writes what it could do into the DOM, which Chrome prints.
 * A local test: it needs Chrome on this machine (`HAKEMLI_CHROME`, or the usual macOS path). The gate checks the same
 * policy as text in `csp.test.ts`.
 */
const CHROME = process.env.HAKEMLI_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const run = promisify(execFile);

// A one-pixel PNG.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const SEED = `<!doctype html><html><body><pre id="out"></pre><script>
localStorage.setItem('probe', 'share-secret'); sessionStorage.setItem('probe', 'share-secret');
document.getElementById('out').textContent = JSON.stringify({ cookie: document.cookie, localStorage: localStorage.getItem('probe') });
</script></body></html>`;

const PROBE = `<!doctype html><html><body><pre id="out"></pre><img id="pic" alt=""><script>
const out = { ran: true };
const read = (name, fn) => { try { out[name] = 'read:' + fn(); } catch (e) { out[name] = 'blocked:' + e.name; } };
read('cookie', () => document.cookie);
read('localStorage', () => localStorage.getItem('probe'));
read('sessionStorage', () => sessionStorage.getItem('probe'));
read('indexedDB', () => typeof indexedDB.open('probe'));
out.origin = String(self.origin);
const show = () => { document.getElementById('out').textContent = JSON.stringify(out); };
fetch('/collect').then(() => { out.fetch = 'sent'; show(); }, () => { out.fetch = 'blocked'; show(); });
const pic = document.getElementById('pic');
pic.onload = () => { out.picture = 'loaded'; show(); };
pic.onerror = () => { out.picture = 'failed'; show(); };
pic.src = location.pathname + '/m/pic.png';
show();
</script></body></html>`;

let server: Server;
let origin = '';
let profile = '';
const collected: string[] = [];

function policy(sandbox: boolean): string {
  const csp = reportCsp({ scriptHashes: inlineScriptHashes(PROBE), self: origin, buckets: [] });
  return sandbox ? csp : csp.replace('; sandbox allow-scripts', '');
}

async function dump(path: string): Promise<Record<string, string | boolean>> {
  const { stdout } = await run(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--virtual-time-budget=5000', '--dump-dom', `${origin}${path}`], { timeout: 30_000 });
  const text = /<pre id="out">([\s\S]*?)<\/pre>/.exec(stdout)?.[1] ?? '{}';
  return JSON.parse(text.replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as Record<string, string | boolean>;
}

describe.skipIf(!existsSync(CHROME))('the report policy in Chrome', () => {
  beforeAll(async () => {
    profile = mkdtempSync(join(tmpdir(), 'hakemli-sandbox-'));
    server = createServer((request, response) => {
      const url = request.url ?? '/';
      if (url === '/seed') {
        // A lasting cookie: each page is a new Chrome on the same profile, and a session cookie would not outlive the first.
        response.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'probe=share-secret; Path=/; Max-Age=3600' }).end(SEED);
      } else if (url === '/r/report' || url === '/r/unsandboxed') {
        response.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': policy(url === '/r/report') }).end(PROBE);
      } else if (url.endsWith('/m/pic.png')) {
        response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL);
      } else if (url === '/favicon.ico') {
        // The browser asks for it by itself, not the page.
        response.writeHead(404).end();
      } else {
        collected.push(url);
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    // The share origin's own page leaves a cookie and storage behind, as a session of a later public test would.
    expect(await dump('/seed')).toEqual({ cookie: 'probe=share-secret', localStorage: 'share-secret' });
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (profile) rmSync(profile, { recursive: true, force: true });
  });

  it('runs the report\'s script in an opaque origin: no cookie, no storage, no call out, and its picture still shows', async () => {
    const out = await dump('/r/report');
    expect(out).toMatchObject({
      ran: true,
      cookie: 'blocked:SecurityError',
      localStorage: 'blocked:SecurityError',
      sessionStorage: 'blocked:SecurityError',
      indexedDB: 'blocked:SecurityError',
      origin: 'null',
      fetch: 'blocked',
      picture: 'loaded',
    });
    expect(collected).toEqual([]);
  }, 60_000);

  it('would let the same script read all of it without the sandbox directive, which is why the policy has it', async () => {
    const out = await dump('/r/unsandboxed');
    expect(out).toMatchObject({ ran: true, cookie: 'read:probe=share-secret', localStorage: 'read:share-secret', sessionStorage: expect.stringMatching(/^read:/), fetch: 'blocked' });
  }, 60_000);
});
