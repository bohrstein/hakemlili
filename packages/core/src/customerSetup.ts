/**
 * What the console hands a customer's developer to let us read one folder of their bucket: the command that creates
 * the read-only role from our template, and the CORS rule with the command that applies it. Every value is quoted
 * for a POSIX shell, so a folder name with a space or a dollar sign cannot turn into a second command.
 * Templates and the reasons behind them: docs/architecture/bucket-access.md and infra/.
 */
import { ownershipMarkerKey } from './connectionRules';

export const TEMPLATE_FILE = 'hakemli-customer-role.yaml';
export const CORS_FILE = 'hakemli-cors.json';
export const STACK_NAME = 'hakemli-reader';

/** One argument for a POSIX shell: in single quotes, with each single quote closed, escaped and reopened. */
export function shellQuote(value: string): string {
  return /^[A-Za-z0-9_./:=@,+-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

export type CustomerSetupInput = {
  bucket: string;
  region: string;
  prefix: string;
  externalId: string;
  /** Our broker role. Unknown until the AWS account exists (H-05): the command then shows a placeholder. */
  brokerRoleArn: string | null;
  /** The origins that read the bucket from a browser: the app and the share pages. */
  origins: readonly string[];
};

export const BROKER_PLACEHOLDER = '<HAKEMLI_BROKER_ROLE_ARN>';

export function roleCommand(input: CustomerSetupInput): string {
  const parameters = [
    `BucketName=${input.bucket}`,
    `Prefix=${input.prefix}`,
    `ExternalId=${input.externalId}`,
    `BrokerRoleArn=${input.brokerRoleArn ?? BROKER_PLACEHOLDER}`,
  ].map((parameter) => (parameter.endsWith(BROKER_PLACEHOLDER) ? `'${parameter}'` : shellQuote(parameter)));
  return [
    'aws cloudformation deploy \\',
    `  --template-file ${TEMPLATE_FILE} \\`,
    `  --stack-name ${STACK_NAME} \\`,
    '  --capabilities CAPABILITY_NAMED_IAM \\',
    `  --region ${shellQuote(input.region)} \\`,
    `  --parameter-overrides ${parameters.join(' ')}`,
  ].join('\n');
}

/** The CORS rule of infra/bucket-cors.json with our origins filled in. */
export function corsRule(origins: readonly string[]): string {
  const rule = {
    CORSRules: [
      {
        AllowedOrigins: [...origins],
        AllowedMethods: ['GET', 'HEAD'],
        AllowedHeaders: ['Range'],
        ExposeHeaders: ['Content-Length', 'Content-Range', 'Content-Type'],
        MaxAgeSeconds: 3600,
      },
    ],
  };
  return `${JSON.stringify(rule, null, 2)}\n`;
}

/** Applies the rule. It replaces the bucket's whole CORS configuration, which the console says next to it. */
export function corsCommand(input: Pick<CustomerSetupInput, 'bucket' | 'region'>): string {
  return `aws s3api put-bucket-cors --bucket ${shellQuote(input.bucket)} --region ${shellQuote(input.region)} --cors-configuration file://${CORS_FILE}`;
}

/** The output of the stack, which the customer's developer sends back. */
export const ROLE_OUTPUT_COMMAND = `aws cloudformation describe-stacks --stack-name ${STACK_NAME} --query "Stacks[0].Outputs[?OutputKey=='RoleArn'].OutputValue" --output text`;

// ── Google Cloud Storage (D-041) ─────────────────────────────────────────────────────────────────────────────────────

export const GCS_CORS_FILE = 'hakemli-gcs-cors.json';
export const OWNER_FILE = 'hakemli-owner';
/** Our reader service account. Unknown until our Google Cloud project exists: the command then shows a placeholder. */
export const READER_PLACEHOLDER = '<HAKEMLI_GCS_READER>';

export type GcsSetupInput = {
  bucket: string;
  prefix: string;
  externalId: string;
  reader: string | null;
  origins: readonly string[];
};

/** Lets our reader account read the bucket's objects (list and get). */
export function gcsGrantCommand(input: Pick<GcsSetupInput, 'bucket' | 'reader'>): string {
  const member = input.reader ? shellQuote(`--member=serviceAccount:${input.reader}`) : `'--member=serviceAccount:${READER_PLACEHOLDER}'`;
  return [
    `gcloud storage buckets add-iam-policy-binding ${shellQuote(`gs://${input.bucket}`)} \\`,
    `  ${member} \\`,
    '  --role=roles/storage.objectViewer',
  ].join('\n');
}

/** Puts the connection's empty marker file in its folder: only someone who writes to the bucket can. */
export function gcsOwnershipCommand(input: Pick<GcsSetupInput, 'bucket' | 'prefix' | 'externalId'>): string {
  return [`touch ${OWNER_FILE}`, `gcloud storage cp ${OWNER_FILE} ${shellQuote(`gs://${input.bucket}/${ownershipMarkerKey(input.prefix, input.externalId)}`)}`].join('\n');
}

/**
 * The CORS rule in Google Cloud Storage's form. `responseHeader` names the headers a browser may send and read, so it
 * holds `Range` as well as what a range answer carries.
 */
export function gcsCorsRule(origins: readonly string[]): string {
  const rule = [{ origin: [...origins], method: ['GET', 'HEAD'], responseHeader: ['Content-Type', 'Content-Length', 'Content-Range', 'Range'], maxAgeSeconds: 3600 }];
  return `${JSON.stringify(rule, null, 2)}\n`;
}

/** Applies the rule. Like S3's, it replaces the bucket's whole CORS configuration. */
export function gcsCorsCommand(input: Pick<GcsSetupInput, 'bucket'>): string {
  return `gcloud storage buckets update ${shellQuote(`gs://${input.bucket}`)} --cors-file=${GCS_CORS_FILE}`;
}
