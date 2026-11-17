/**
 * The one error type of the connector (docs/architecture/bucket-access.md).
 *
 * Messages are fixed sentences chosen by `code`; they never embed a caller-supplied or upstream string, and the error
 * never carries a `cause`. That is how a signed URL, a key, a token or an external id cannot leak through `String(err)`,
 * a log line or JSON. `detail` is a short closed token (an AWS error class name or one of ours), never free text.
 */
export type ConnectorErrorCode =
  | 'invalid_connection'
  | 'invalid_config'
  | 'invalid_key'
  | 'invalid_options'
  | 'invalid_range'
  | 'unsafe_url'
  | 'source_refused'
  | 'credentials_failed'
  | 'access_denied'
  | 'not_found'
  | 'wrong_region'
  | 'range_too_large'
  | 'upstream_failed';

const MESSAGES: Record<ConnectorErrorCode, string> = {
  invalid_connection: 'The connection is not valid.',
  invalid_config: 'The connector configuration is not valid.',
  invalid_key: 'The storage key is not allowed for this connection.',
  invalid_options: 'The request options are not valid.',
  invalid_range: 'The byte range is not valid.',
  unsafe_url: 'The URL is not an https address of the storage service.',
  source_refused: 'The credential source refused this connection.',
  credentials_failed: 'Credentials could not be obtained.',
  access_denied: 'The bucket refused the request.',
  not_found: 'The object does not exist.',
  wrong_region: 'The bucket is in another region than the connection says.',
  range_too_large: 'The requested byte range is larger than the limit.',
  upstream_failed: 'The storage service request failed.',
};

const DETAIL = /^[A-Za-z0-9_.-]{1,64}$/;

export class ConnectorError extends Error {
  readonly code: ConnectorErrorCode;
  readonly detail?: string;

  /** `note` is appended to the fixed message; pass only text written in this package (field names, limits). */
  constructor(code: ConnectorErrorCode, options: { detail?: string; note?: string } = {}) {
    super(options.note ? `${MESSAGES[code]} ${options.note}` : MESSAGES[code]);
    this.name = 'ConnectorError';
    this.code = code;
    if (options.detail && DETAIL.test(options.detail)) this.detail = options.detail;
  }
}

/** Translates an AWS SDK failure into a ConnectorError without forwarding its message. */
export function fromAwsError(error: unknown): ConnectorError {
  if (error instanceof ConnectorError) return error;
  const name = typeof (error as { name?: unknown })?.name === 'string' ? (error as { name: string }).name : 'Unknown';
  const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
  const detail = DETAIL.test(name) ? name : 'Unknown';
  if (name === 'NoSuchKey' || name === 'NotFound' || name === 'NoSuchBucket' || status === 404) {
    return new ConnectorError('not_found', { detail });
  }
  // S3 answers a request sent to the wrong region with a redirect, which the SDK does not follow.
  if (name === 'PermanentRedirect' || name === 'AuthorizationHeaderMalformed' || status === 301) {
    return new ConnectorError('wrong_region', { detail });
  }
  if (name === 'InvalidRange' || status === 416) return new ConnectorError('invalid_range', { detail });
  if (name === 'AccessDenied' || name === 'Forbidden' || name === 'AllAccessDisabled' || status === 403) {
    return new ConnectorError('access_denied', { detail });
  }
  return new ConnectorError('upstream_failed', { detail });
}
