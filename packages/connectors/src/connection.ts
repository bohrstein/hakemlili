/**
 * A customer's bucket connection and its validation. Everything here comes from a customer, so it is checked hard.
 * Rules: docs/architecture/bucket-access.md (Connection shape). A whole-bucket connection is not supported: the prefix is
 * required. No custom endpoint is ever accepted (the schema is strict, so an `endpoint` field is an error).
 */
import { isValidBucketName, isValidStorageKey } from '@hakemli/core';
import { z } from 'zod';
import { ConnectorError } from './errors';

/** A connection to an S3 bucket. `provider` may be left out: S3 is what a connection was before there were others. */
export type S3Connection = {
  provider?: 's3';
  id: string;
  bucket: string;
  region: string;
  /** Normalised: no trailing slash. Objects of the connection are the keys under `${prefix}/`. */
  prefix: string;
  roleArn?: string;
  externalId?: string;
};

/**
 * A connection to a Google Cloud Storage bucket (D-041). No region: a link and the JSON API name the bucket alone. The
 * external id names the marker file that ties the folder to this connection.
 */
export type GcsConnection = {
  provider: 'gcs';
  id: string;
  bucket: string;
  prefix: string;
  externalId: string;
};

export type Connection = S3Connection | GcsConnection;

export const isGcs = (connection: Connection): connection is GcsConnection => connection.provider === 'gcs';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export const bucketSchema = z
  .string({ required_error: 'bucket is required' })
  .min(3, 'bucket must be 3 to 63 characters')
  .max(63, 'bucket must be 3 to 63 characters')
  .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/, 'bucket may use lowercase letters, digits, hyphens and dots, and must start and end with a letter or digit')
  .refine((v) => !v.includes('..'), 'bucket must not contain adjacent dots')
  .refine((v) => !IPV4.test(v), 'bucket must not look like an IP address')
  .refine(
    (v) => !/^(xn--|sthree-|amzn-s3-demo-)/.test(v) && !/(-s3alias|--ol-s3|--x-s3)$/.test(v),
    'bucket uses a name pattern that Amazon reserves',
  );

export const regionSchema = z
  .string({ required_error: 'region is required' })
  .regex(/^(us|eu|ap|sa|ca|me|af|il|mx)-[a-z]+-\d{1,2}$/, 'region must be a standard AWS region such as eu-central-1')
  .refine((v) => !v.startsWith('cn-') && !v.startsWith('us-gov-') && !v.includes('iso'), 'region must be in the standard AWS partition');

export const prefixSchema = z
  .string({ required_error: 'prefix is required' })
  .transform((v) => (v.endsWith('/') ? v.slice(0, -1) : v))
  .refine((v) => isValidStorageKey(v), 'prefix must be a non-empty relative key without dot segments');

/** The role name must start with `hakemli-`, so the broker's own permission can be limited to `role/hakemli-*`. */
export const roleArnSchema = z
  .string()
  .regex(/^arn:aws:iam::\d{12}:role\/hakemli-[A-Za-z0-9+=,.@_-]{1,56}$/, 'roleArn must be an IAM role ARN whose name starts with hakemli-');

export const externalIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_+=,.@:/-]{16,128}$/, 'externalId must be 16 to 128 characters of letters, digits and _+=,.@:/-');

const idSchema = z.string({ required_error: 'id is required' }).min(1, 'id is required').max(128, 'id is too long');

export const connectionSchema = z
  .object({
    provider: z.literal('s3').optional(),
    id: idSchema,
    bucket: bucketSchema,
    region: regionSchema,
    prefix: prefixSchema,
    roleArn: roleArnSchema.optional(),
    externalId: externalIdSchema.optional(),
  })
  .strict('only id, bucket, region, prefix, roleArn and externalId are accepted');

/** Google Cloud Storage's names, as core's `isValidBucketName(name, 'gcs')` has them. */
export const gcsBucketSchema = z
  .string({ required_error: 'bucket is required' })
  .refine((v) => isValidBucketName(v, 'gcs'), 'bucket must be 3 to 63 lowercase letters, digits, dots, hyphens and underscores, without goog at the start or google inside');

export const gcsConnectionSchema = z
  .object({
    provider: z.literal('gcs'),
    id: idSchema,
    bucket: gcsBucketSchema,
    prefix: prefixSchema,
    externalId: externalIdSchema,
  })
  .strict('only provider, id, bucket, prefix and externalId are accepted for Google Cloud Storage');

export function parseConnection(input: unknown): Connection {
  const gcs = typeof input === 'object' && input !== null && (input as { provider?: unknown }).provider === 'gcs';
  const result = gcs ? gcsConnectionSchema.safeParse(input) : connectionSchema.safeParse(input);
  if (result.success) return result.data;
  // Field names and our own rule texts only: never the received values.
  const note = result.error.issues
    .map((issue) => `${issue.path.join('.') || 'connection'}: ${issue.message}.`)
    .join(' ');
  throw new ConnectorError('invalid_connection', { note });
}
