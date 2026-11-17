import { describe, expect, it } from 'vitest';
import { BROKER_PLACEHOLDER, READER_PLACEHOLDER, corsCommand, corsRule, gcsCorsCommand, gcsCorsRule, gcsGrantCommand, gcsOwnershipCommand, roleCommand, shellQuote } from '../customerSetup';

const INPUT = {
  bucket: 'example-bucket',
  region: 'eu-central-1',
  prefix: 'exports/2026',
  externalId: 'hk_0123456789abcdef0123456789abcdef',
  brokerRoleArn: 'arn:aws:iam::123456789012:role/hakemli-broker',
  origins: ['https://app.example.com', 'https://share.example.com'],
};

describe('shellQuote', () => {
  it('leaves a plain word alone', () => {
    expect(shellQuote('exports/2026')).toBe('exports/2026');
    expect(shellQuote('BucketName=example-bucket')).toBe('BucketName=example-bucket');
  });

  it('quotes anything a shell would read as more than one plain word', () => {
    expect(shellQuote('a b')).toBe("'a b'");
    expect(shellQuote('$(rm -rf ~)')).toBe("'$(rm -rf ~)'");
    expect(shellQuote('it\'s')).toBe(`'it'\\''s'`);
    expect(shellQuote('`x`;y')).toBe("'`x`;y'");
    expect(shellQuote('')).toBe("''");
  });
});

describe('roleCommand', () => {
  it('deploys our template with the connection filled in', () => {
    const command = roleCommand(INPUT);
    expect(command).toContain('aws cloudformation deploy');
    expect(command).toContain('--template-file hakemli-customer-role.yaml');
    expect(command).toContain('--capabilities CAPABILITY_NAMED_IAM');
    expect(command).toContain('--region eu-central-1');
    expect(command).toContain('BucketName=example-bucket Prefix=exports/2026 ExternalId=hk_0123456789abcdef0123456789abcdef BrokerRoleArn=arn:aws:iam::123456789012:role/hakemli-broker');
  });

  it('keeps a folder with shell characters inside one quoted argument', () => {
    const command = roleCommand({ ...INPUT, prefix: 'my videos/$HOME;`id`' });
    expect(command).toContain("'Prefix=my videos/$HOME;`id`'");
  });

  it('shows a placeholder, quoted, when our broker role does not exist yet', () => {
    expect(roleCommand({ ...INPUT, brokerRoleArn: null })).toContain(`'BrokerRoleArn=${BROKER_PLACEHOLDER}'`);
  });
});

describe('CORS', () => {
  it('allows reading with a range from our origins only', () => {
    const rule = JSON.parse(corsRule(INPUT.origins));
    expect(rule).toEqual({
      CORSRules: [
        {
          AllowedOrigins: ['https://app.example.com', 'https://share.example.com'],
          AllowedMethods: ['GET', 'HEAD'],
          AllowedHeaders: ['Range'],
          ExposeHeaders: ['Content-Length', 'Content-Range', 'Content-Type'],
          MaxAgeSeconds: 3600,
        },
      ],
    });
  });

  it('applies the rule to the connection\'s bucket in its region', () => {
    expect(corsCommand(INPUT)).toBe('aws s3api put-bucket-cors --bucket example-bucket --region eu-central-1 --cors-configuration file://hakemli-cors.json');
  });
});

describe('Google Cloud Storage setup', () => {
  const GCS = { bucket: 'example_renders', prefix: 'exports/2026', externalId: INPUT.externalId, reader: 'hakemli-reader@hakemli-prod.iam.gserviceaccount.com', origins: INPUT.origins };

  it('grants our reader account read access to the bucket\'s objects', () => {
    expect(gcsGrantCommand(GCS)).toBe(
      ['gcloud storage buckets add-iam-policy-binding gs://example_renders \\', '  --member=serviceAccount:hakemli-reader@hakemli-prod.iam.gserviceaccount.com \\', '  --role=roles/storage.objectViewer'].join('\n'),
    );
  });

  it('shows a placeholder, quoted, until our reader account exists', () => {
    expect(gcsGrantCommand({ ...GCS, reader: null })).toContain(`'--member=serviceAccount:${READER_PLACEHOLDER}'`);
  });

  it('puts the empty marker named after the external id in the folder, quoted', () => {
    expect(gcsOwnershipCommand(GCS)).toBe(`touch hakemli-owner\ngcloud storage cp hakemli-owner gs://example_renders/exports/2026/.hakemli-${INPUT.externalId}`);
    expect(gcsOwnershipCommand({ ...GCS, prefix: "it's $HOME" })).toContain(`'gs://example_renders/it'\\''s $HOME/.hakemli-${INPUT.externalId}'`);
  });

  it('allows reading with a range from our origins only, in Google\'s form', () => {
    expect(JSON.parse(gcsCorsRule(GCS.origins))).toEqual([
      { origin: ['https://app.example.com', 'https://share.example.com'], method: ['GET', 'HEAD'], responseHeader: ['Content-Type', 'Content-Length', 'Content-Range', 'Range'], maxAgeSeconds: 3600 },
    ]);
    expect(gcsCorsCommand(GCS)).toBe('gcloud storage buckets update gs://example_renders --cors-file=hakemli-gcs-cors.json');
  });
});
