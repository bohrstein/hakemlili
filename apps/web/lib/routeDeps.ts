import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { beginImport, createShareLink, deskMediaGrants, failImport, getConnection, getDataset, getImport, getStudy, importStep, insight, listFields, mediaGrant, publishReport, recordCheck, whoami } from '@hakemli/db';
import { apiLimiter, checkLimiter, checker, importLimiter, linkLimiter, manifestReader, mediaLimiter, reportLimiter, signLimiter, signer, snapshotLimiter } from './bucket';
import type { ApiDeps } from './apiRoute';
import type { CheckDeps } from './connectionCheck';
import type { ImportDeps } from './importRoute';
import { subjectOf } from './jwt';
import type { MediaDeps } from './media';
import type { LinkDeps, ReportDeps } from './reportRoutes';
import type { SnapshotDeps } from './snapshotRoute';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './env';
import { serverSupabase } from './supabase/server';

/** The real dependencies of the media and check routes: the person's session, the database as them, the connector. */
async function session() {
  const supabase = await serverSupabase();
  // Only the token's subject is read here, for a rate limit and an early 401; the database checks the token itself.
  const userId = async () => subjectOf((await supabase.auth.getSession()).data.session?.access_token);
  return { supabase, userId };
}

export async function mediaDeps(kind: 'get' | 'sign'): Promise<MediaDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    // A member reads under a connection; a reviewer reads the parts the desk shows of a task issued to them, in the
    // connection each is in (`source`).
    grant: (context, keys, source) => (context.kind === 'task' ? deskMediaGrants(supabase, context.id, keys, source) : mediaGrant(supabase, context.id, keys)),
    sign: signer(),
    limiter: kind === 'get' ? mediaLimiter : signLimiter,
    now: () => Date.now(),
  };
}

export async function checkDeps(): Promise<CheckDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    connection: (id) => getConnection(supabase, id),
    roleIn: async (orgId) => (await whoami(supabase))?.orgs.find((org) => org.id === orgId)?.role ?? null,
    run: checker(),
    record: (id, check) => recordCheck(supabase, id, check),
    limiter: checkLimiter,
    now: () => Date.now(),
  };
}

export async function importDeps(): Promise<ImportDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    dataset: (id) => getDataset(supabase, id),
    connection: (id) => getConnection(supabase, id),
    roleIn: async (orgId) => (await whoami(supabase))?.orgs.find((org) => org.id === orgId)?.role ?? null,
    reader: manifestReader(),
    begin: (datasetId, input) => beginImport(supabase, datasetId, { ...input, source: 'bucket' }),
    getImport: (id) => getImport(supabase, id),
    step: (importId, read) => importStep(supabase, importId, read),
    fail: (importId) => failImport(supabase, importId),
    limiter: importLimiter,
    now: () => Date.now(),
  };
}

export async function reportDeps(): Promise<ReportDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    roleIn: async (orgId) => (await whoami(supabase))?.orgs.find((org) => org.id === orgId)?.role ?? null,
    connection: (id) => getConnection(supabase, id),
    publish: (orgId, input) => publishReport(supabase, orgId, input),
    // Server only: the same key the share server opens reports with (docs/engineering/setup.md).
    vaultKey: process.env.HAKEMLI_VAULT_KEY ?? '',
    limiter: reportLimiter,
    now: () => Date.now(),
  };
}

export async function linkDeps(): Promise<LinkDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    create: (reportId, input) => createShareLink(supabase, reportId, input),
    shareOrigin: process.env.HAKEMLI_SHARE_ORIGIN ?? '',
    limiter: linkLimiter,
    now: () => Date.now(),
  };
}

export async function snapshotDeps(): Promise<SnapshotDeps> {
  const { supabase, userId } = await session();
  return {
    userId,
    study: (id) => getStudy(supabase, id),
    roleIn: async (orgId) => (await whoami(supabase))?.orgs.find((org) => org.id === orgId)?.role ?? null,
    fields: (datasetId) => listFields(supabase, datasetId),
    insight: (query) => insight(supabase, query),
    publish: (orgId, input) => publishReport(supabase, orgId, input),
    vaultKey: process.env.HAKEMLI_VAULT_KEY ?? '',
    limiter: snapshotLimiter,
    now: () => Date.now(),
  };
}

/**
 * The key API's dependencies: the database as nobody (its public key, no cookies, no session to keep or refresh). The
 * caller's key is the credential, and the database checks it (D-044).
 */
export function apiDeps(): ApiDeps {
  const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return { client, limiter: apiLimiter, now: () => Date.now() };
}
