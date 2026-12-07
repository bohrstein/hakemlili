/**
 * The two routes of the console's reports, as plain functions (docs/architecture/security.md, "Origins, headers,
 * uploaded HTML" and "Share links"). The route files give them a session, the database and the vault key; tests give
 * them stand-ins.
 *
 * - `publishUpload`: POST /api/reports. The browser sends the document gzipped (a function takes about 4.5 MB); this
 *   finds its inline scripts and the bucket objects it names under the chosen connection, seals it with the vault key
 *   (which never leaves the server) and publishes it as the caller, so the database checks the role again.
 * - `createLink`: POST /api/reports/:id/links. Makes a link's secret here, sends only its hash to the database and
 *   answers the address once.
 */
import { gunzipSync } from 'node:zlib';
import { REPORT_LIMITS, REPORT_SLUG, hasRole, reportMediaKeys, reportSlug, sealBinding, type RateLimiter, type Role } from '@hakemli/core';
import { inlineScriptHashes, newToken, seal } from '@hakemli/core/node';
import { DbError, type ConnectionRecord, type ReportInput } from '@hakemli/db';
import { z } from 'zod';
import { logEvent, type LogFields } from './log';

export type ReportDeps = {
  userId(): Promise<string | null>;
  roleIn(orgId: string): Promise<Role | null>;
  connection(id: string): Promise<(ConnectionRecord & { orgId: string }) | null>;
  publish(orgId: string, input: ReportInput): Promise<string>;
  /** The vault key (base64); empty when it is not set. */
  vaultKey: string;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

export type LinkDeps = {
  userId(): Promise<string | null>;
  create(reportId: string, input: { token: string; recipient: string; days: number }): Promise<{ id: string; expiresAt: string }>;
  /** The share origin links open on; empty when it is not set. */
  shareOrigin: string;
  limiter: RateLimiter;
  now(): number;
  log?: (event: string, fields: LogFields) => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status: number, code: string) => json(status, { error: code, code });

function refused(error: unknown): Response {
  if (error instanceof DbError) {
    if (error.code === 'signed_out') return fail(401, 'signed_out');
    if (error.code === 'forbidden') return fail(403, 'forbidden');
    if (error.code === 'invalid') return fail(400, 'invalid');
    if (error.code === 'not_found') return fail(404, 'not_found');
    if (error.code === 'conflict') return fail(409, 'conflict');
  }
  return fail(503, 'unavailable');
}

const tooOften = () => json(429, { error: 'too_often', code: 'too_often' });

const uploadFields = z.object({
  org: z.string().regex(UUID),
  title: z.string().trim().min(1).max(REPORT_LIMITS.titleLength),
  slug: z.union([z.literal(''), z.string().regex(REPORT_SLUG)]),
  connection: z.union([z.literal(''), z.string().regex(UUID)]),
});

const field = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

/** Publishes an uploaded report. Answers what was found, so the console can say it before anyone gets a link. */
export async function publishUpload(form: FormData | null, deps: ReportDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return fail(401, 'signed_out');
  if (!deps.limiter.take(user, deps.now())) return tooOften();
  if (!form) return fail(400, 'invalid');
  const fields = uploadFields.safeParse({ org: field(form, 'org'), title: field(form, 'title'), slug: field(form, 'slug'), connection: field(form, 'connection') });
  if (!fields.success) return fail(400, 'invalid');
  const { org: orgId, title, connection: connectionId } = fields.data;
  const slug = fields.data.slug || reportSlug(title);
  const file = form.get('file');
  if (!(file instanceof Blob)) return fail(400, 'no_file');
  if (file.size > REPORT_LIMITS.uploadBytes) return fail(413, 'too_large');
  if (!hasRole(await deps.roleIn(orgId), 'editor')) return fail(403, 'forbidden');
  if (!deps.vaultKey) {
    log('reports.not_configured', {});
    return fail(503, 'not_configured');
  }

  let html: string;
  try {
    const bytes = gunzipSync(Buffer.from(await file.arrayBuffer()), { maxOutputLength: REPORT_LIMITS.bytes });
    html = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    // More than the limit once unpacked, not gzip, or not UTF-8.
    return (error as { code?: string })?.code === 'ERR_BUFFER_TOO_LARGE' ? fail(413, 'too_large') : fail(400, 'not_html');
  }
  if (!/<html[\s>]|<!doctype html/i.test(html.slice(0, 4096))) return fail(400, 'not_html');

  let keys: string[] = [];
  if (connectionId) {
    let connection: (ConnectionRecord & { orgId: string }) | null;
    try {
      connection = await deps.connection(connectionId);
    } catch (error) {
      return refused(error);
    }
    if (!connection || connection.orgId !== orgId) return fail(404, 'not_found');
    keys = reportMediaKeys(html, connection.prefix);
  }
  const scriptHashes = inlineScriptHashes(html);
  if (keys.length > REPORT_LIMITS.keys || scriptHashes.length > REPORT_LIMITS.scripts) return fail(400, 'too_many');

  let sealed: string;
  try {
    sealed = seal(html, sealBinding(orgId, slug), deps.vaultKey);
  } catch {
    log('reports.seal_failed', {});
    return fail(503, 'not_configured');
  }
  const sizeBytes = Buffer.byteLength(html, 'utf8');
  try {
    const id = await deps.publish(orgId, { slug, title, sealed, scriptHashes, sizeBytes, connectionId: connectionId || null, keys });
    log('reports.published', { report: id, media: keys.length, scripts: scriptHashes.length, bytes: sizeBytes });
    return json(201, { id, slug, media: keys.length, scripts: scriptHashes.length, sizeBytes });
  } catch (error) {
    return refused(error);
  }
}

const linkInput = z.object({
  recipient: z.string().trim().min(1).max(REPORT_LIMITS.recipientLength),
  days: z.number().int().min(REPORT_LIMITS.minDays).max(REPORT_LIMITS.maxDays),
});

/** A new link for one recipient: the address and its expiry. The token is stored in the database for later retrieval. */
export async function createLink(reportId: string, body: unknown, deps: LinkDeps): Promise<Response> {
  const log = deps.log ?? logEvent;
  const user = await deps.userId();
  if (!user) return fail(401, 'signed_out');
  if (!deps.limiter.take(user, deps.now())) return tooOften();
  const input = linkInput.safeParse(body);
  if (!UUID.test(reportId) || !input.success) return fail(400, 'invalid');
  let origin: string;
  try {
    origin = new URL(deps.shareOrigin).origin;
  } catch {
    // Without the share origin the address could not be shown, and a link nobody can see is no use.
    log('reports.share_origin_missing', {});
    return fail(503, 'not_configured');
  }
  const token = newToken();
  try {
    const made = await deps.create(reportId, { token, recipient: input.data.recipient, days: input.data.days });
    return json(201, { id: made.id, url: `${origin}/r/${token}`, expiresAt: made.expiresAt });
  } catch (error) {
    return refused(error);
  }
}
