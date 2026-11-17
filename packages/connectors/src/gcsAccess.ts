/**
 * Our way into Google Cloud Storage (docs/architecture/bucket-access.md, "Google Cloud Storage"; D-041). Customers grant
 * one reader service account of ours; we never hold a key of it. A token allowed to act as the reader comes from the
 * operator's own gcloud login on a laptop (`adc`) or from the hosting platform's OIDC token through workload identity
 * federation in production (`oidc-federation`). With it we ask Google's IAM Credentials API for a short read-only token
 * of the reader, and for signatures made with the reader's key, which Google holds.
 *
 * Every call is plain https and bounded in time. An error names the step in its `detail`, never a token, a refresh
 * token or the text of an answer.
 */
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ConnectorError } from './errors';

export const GCS_READ_SCOPE = 'https://www.googleapis.com/auth/devstorage.read_only';
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const USER_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const STS_URL = 'https://sts.googleapis.com/v1/token';
const IAM_CREDENTIALS = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/';
const REQUEST_TIMEOUT_MS = 15_000;
/** A cached token is used while it has more than this left; a link signed with it does not depend on it. */
const MIN_REMAINING_MS = 5 * 60_000;
const READER_LIFETIME = '3600s';

/** A service account of ours, as Google names one. */
export const READER_EMAIL = /^[a-z][a-z0-9-]{4,28}[a-z0-9]@[a-z][a-z0-9-]{4,28}[a-z0-9]\.iam\.gserviceaccount\.com$/;

export type GcsAccess = {
  kind: 'adc' | 'oidc-federation';
  /** The reader account: the identity customers grant, and the signer of links. */
  reader: string;
  /** A read-only storage token of the reader. */
  readerToken(): Promise<string>;
  /** These bytes signed with the reader's key (RSA-SHA256), by Google's IAM Credentials API. */
  signBlob(bytes: Uint8Array): Promise<Uint8Array>;
};

type Token = { value: string; expiresAt: number };

/** One token at a time: reused while it lasts, one request for callers that ask together, a failure not kept. */
function tokenCache(fetchToken: () => Promise<Token>, now: () => number): () => Promise<string> {
  let current: Token | null = null;
  let pending: Promise<Token> | null = null;
  return async () => {
    if (current && current.expiresAt - now() > MIN_REMAINING_MS) return current.value;
    pending ??= fetchToken()
      .then((token) => {
        current = token;
        return token;
      })
      .finally(() => {
        pending = null;
      });
    return (await pending).value;
  };
}

/** A POST to one of Google's token endpoints; its answer as an object, or a `credentials_failed` naming the step. */
async function post(fetchImpl: typeof fetch, url: string, init: { headers: Record<string, string>; body: string }, step: string): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, { method: 'POST', ...init, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    // A network error's message can carry the URL and what was sent; it is dropped.
    throw new ConnectorError('credentials_failed', { detail: step });
  }
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {
      // Not needed.
    }
    throw new ConnectorError('credentials_failed', { detail: `${step}.${response.status}` });
  }
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null) return body as Record<string, unknown>;
  } catch {
    // Falls through.
  }
  throw new ConnectorError('credentials_failed', { detail: step });
}

const form = (fields: Record<string, string>) => ({ headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

function oauthToken(body: Record<string, unknown>, now: () => number, step: string): Token {
  const value = body.access_token;
  const seconds = Number(body.expires_in);
  if (typeof value !== 'string' || value === '' || !Number.isFinite(seconds) || seconds <= 0) throw new ConnectorError('credentials_failed', { detail: step });
  return { value, expiresAt: now() + seconds * 1000 };
}

/** Where `gcloud auth application-default login` writes its file. */
export function defaultAdcFile(env: Record<string, string | undefined> = process.env): string {
  if (process.platform === 'win32' && env.APPDATA) return join(env.APPDATA, 'gcloud', 'application_default_credentials.json');
  return join(homedir(), '.config', 'gcloud', 'application_default_credentials.json');
}

export type AdcOptions = {
  file: string;
  fetch: typeof fetch;
  now: () => number;
  /** Replaces reading the file; for tests. */
  read?: (file: string) => Promise<string>;
};

/**
 * The operator's gcloud login on a laptop: the refresh token `gcloud auth application-default login` wrote, traded for
 * a user token. A service account key file is refused: we keep no key of the reader, and no other one either.
 */
export function adcBaseToken(options: AdcOptions): () => Promise<Token> {
  const read = options.read ?? ((file: string) => readFile(file, 'utf8'));
  return async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await read(options.file));
    } catch {
      throw new ConnectorError('credentials_failed', { detail: 'GcpAdcMissing', note: 'Run gcloud auth application-default login.' });
    }
    const file = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    if (file.type !== 'authorized_user' || typeof file.client_id !== 'string' || typeof file.client_secret !== 'string' || typeof file.refresh_token !== 'string') {
      throw new ConnectorError('invalid_config', { note: 'The application default credentials must be a gcloud user login; a key file is not accepted.' });
    }
    const body = await post(
      options.fetch,
      USER_TOKEN_URL,
      form({ grant_type: 'refresh_token', client_id: file.client_id, client_secret: file.client_secret, refresh_token: file.refresh_token }),
      'GcpUserToken',
    );
    return oauthToken(body, options.now, 'GcpUserToken');
  };
}

export type FederationOptions = {
  /** The workload identity provider: `//iam.googleapis.com/projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>`. */
  audience: string;
  getOidcToken: () => Promise<string>;
  fetch: typeof fetch;
  now: () => number;
};

/** The hosting platform's OIDC token, exchanged at Google's security token service for a federated token. */
export function federatedBaseToken(options: FederationOptions): () => Promise<Token> {
  return async () => {
    let subject: string;
    try {
      subject = await options.getOidcToken();
    } catch {
      throw new ConnectorError('credentials_failed', { detail: 'OidcToken' });
    }
    const body = await post(
      options.fetch,
      STS_URL,
      form({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        audience: options.audience,
        scope: CLOUD_PLATFORM_SCOPE,
        requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        subject_token: subject,
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      }),
      'GcpStsExchange',
    );
    return oauthToken(body, options.now, 'GcpStsExchange');
  };
}

export type GcsAccessOptions = {
  kind: GcsAccess['kind'];
  reader: string;
  baseToken: () => Promise<Token>;
  fetch: typeof fetch;
  now: () => number;
};

/** The reader's token and signatures, asked for with the base token. */
export function createGcsAccess(options: GcsAccessOptions): GcsAccess {
  if (!READER_EMAIL.test(options.reader)) throw new ConnectorError('invalid_config', { note: 'The reader must be a service account address.' });
  const base = tokenCache(options.baseToken, options.now);
  const asReader = async (action: 'generateAccessToken' | 'signBlob', payload: Record<string, unknown>, step: string) =>
    post(
      options.fetch,
      `${IAM_CREDENTIALS}${options.reader}:${action}`,
      { headers: { Authorization: `Bearer ${await base()}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
      step,
    );

  const readerToken = tokenCache(async () => {
    const body = await asReader('generateAccessToken', { scope: [GCS_READ_SCOPE], lifetime: READER_LIFETIME }, 'GcpImpersonation');
    const expiresAt = typeof body.expireTime === 'string' ? Date.parse(body.expireTime) : Number.NaN;
    if (typeof body.accessToken !== 'string' || body.accessToken === '' || !Number.isFinite(expiresAt)) throw new ConnectorError('credentials_failed', { detail: 'GcpImpersonation' });
    return { value: body.accessToken, expiresAt };
  }, options.now);

  return {
    kind: options.kind,
    reader: options.reader,
    readerToken,
    async signBlob(bytes) {
      const body = await asReader('signBlob', { payload: Buffer.from(bytes).toString('base64') }, 'GcpSignBlob');
      if (typeof body.signedBlob !== 'string' || body.signedBlob === '') throw new ConnectorError('credentials_failed', { detail: 'GcpSignBlob' });
      return new Uint8Array(Buffer.from(body.signedBlob, 'base64'));
    },
  };
}
