# Bucket access

We store no long-lived customer key. The customer grants a read-only role in their own cloud; we obtain short-lived
credentials per request. AWS S3 comes first (Phase 0), Google Cloud Storage next (`P1A-17`, D-040), Azure Blob when a
customer needs it (Phase 3). A dataset may hold files of several connections (D-040): each file is read with its own.

## The chain (AWS)

1. The Vercel function gets Vercel's OIDC token and assumes **our broker role** (`AssumeRoleWithWebIdentity`). The token
   is supplied by the app: `packages/connectors` takes a `getOidcToken: () => Promise<string>` and depends on no hosting
   package.
2. The broker role assumes **the customer's role** with that customer's `ExternalId`.
3. With those credentials we sign a GET for one object (see Link lifetimes below).
4. The browser downloads the object straight from the customer's bucket.

The customer's trust policy names our broker role, not Vercel. Changing hosting changes nothing on the customer's side,
provided the broker role lives from day one in an AWS account that will stay (the account can be transferred to the
company; its id does not change).

## The connection

What a customer gives us, validated by `parseConnection` (everything in it is customer input):

| Field | Rule |
|---|---|
| `bucket` | S3 naming rules: 3 to 63 characters, lowercase letters, digits, hyphens and dots, no leading or trailing dot or hyphen, not an IP address |
| `region` | Standard AWS partition, shaped like `eu-central-1`; `cn-*`, `us-gov-*` and ISO regions are refused |
| `prefix` | **Required and non-empty**: a relative key without `..`, dot segments, a scheme or a query. A trailing slash is accepted and removed. A whole-bucket connection is not supported: the customer's role would then be able to read everything, and signing is limited to one folder by design |
| `roleArn` | `arn:aws:iam::<12 digits>:role/hakemli-<name>`, no role path. The `hakemli-` rule lets the broker's own permission be `sts:AssumeRole` on `arn:aws:iam::*:role/hakemli-*` only |
| `externalId` | 16 to 128 characters of `A-Za-z0-9_+=,.@:/-` |

No endpoint is accepted anywhere: the schema is strict (an `endpoint` field is an error) and the S3 client is built from
the region alone. `roleArn` and `externalId` are mandatory for the `oidc-broker` source and unused by the others.

A connection has a `provider`: `s3` (the default) or `gcs`, chosen when it is made and never changed. A Google Cloud
Storage connection is `{ provider: 'gcs', id, bucket, prefix, externalId }`: Google's bucket names (underscores too, not
`goog` first, no `google`), the same folder rule, no region and no role ("Google Cloud Storage" below).

## Credential sources

`packages/connectors` hides where credentials come from. `HAKEMLI_BUCKET_SOURCE` selects one and has no default:

| Source | Used in | How |
|---|---|---|
| `oidc-broker` | Production | The chain above. Needs `HAKEMLI_AWS_REGION` (STS region) and `HAKEMLI_BROKER_ROLE_ARN` |
| `sso-profile` | A developer's laptop | `fromSSO` with the profile in `HAKEMLI_AWS_SSO_PROFILE`, read directly with the developer's identity (no role assumption). Refuses to exist when `VERCEL` is set |
| `static-dev` | Interim and local only | A read-only IAM user's key from `HAKEMLI_AWS_ACCESS_KEY_ID` and `HAKEMLI_AWS_SECRET_ACCESS_KEY`. Exists because the current hubx bucket is reached this way today; removed once the broker role is in place |

**`static-dev` serves only an allow-list.** These are our own credentials, not a per-customer role. Without a guard,
any organization that typed hubx's bucket name into its own connection would read hubx's files (a confused deputy).
`HAKEMLI_STATIC_DEV_CONNECTIONS` lists the connection ids it may serve, comma-separated; any other connection is refused
with `source_refused` (detail `NotInAllowList`). An empty list is a configuration error.

A missing or inconsistent variable is an error that names the variable and never prints a value. No variable is named
`AWS_*`: Vercel reserves those.

### Credential cache and link lifetimes

Temporary credentials are cached in memory (broker credentials once for all connections, customer credentials per
connection). A cached set is reused only while it outlives what it is needed for:

```
remaining > max(300 s, link lifetime) + 60 s
```

A presigned URL dies when the credentials that signed it expire, so a link must never be signed with credentials that
expire before the link says it does. Chained role sessions last at most one hour. Therefore:

| | Default | Maximum |
|---|---|---|
| Link with static credentials | 900 s | 3600 s |
| Link with temporary credentials | 900 s | 2700 s (so the rule above can be met after a refresh) |

`presignGet` also refuses to sign when the credentials returned would not outlive the link. Concurrent requests for the
same credentials share one call; a failed call is not cached; static keys are reused indefinitely. The cache key of
a customer's credentials is the connection id, role and external id together, written so that no spelling of one
connection's values can be read as another's.

Every call to AWS is bounded (5 s to connect, 15 s for the answer), and so are the check's own requests (10 s each): a
media request waits on these, so a hung endpoint must become an error, not a function that runs until it is killed.

## Templates (files in `infra/`)

The customer role is created by `infra/customer-role.cfn.yaml` (parameters: bucket, prefix, external id, our broker
role ARN, optional KMS key ARN, optional role-name suffix so one account can hold several readers). The policies it
creates are these:

Customer role trust policy:

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "AWS": "arn:aws:iam::<OUR_ACCOUNT_ID>:role/hakemli-broker" },
    "Action": "sts:AssumeRole",
    "Condition": { "StringEquals": { "sts:ExternalId": "<EXTERNAL_ID_FOR_THIS_CUSTOMER>" } }
  }]
}
```

Customer role permissions (the prefix is the customer's choice):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::<BUCKET>/<PREFIX>/*" },
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::<BUCKET>",
      "Condition": { "StringLike": { "s3:prefix": "<PREFIX>/*" } } }
  ]
}
```

Bucket CORS (`infra/bucket-cors.json`; needed for text, waveforms and diffs; plain image and video tags work without
it). CloudFormation cannot change the CORS configuration of a bucket it does not own without a custom-resource Lambda,
and we will not ask customers to run our Lambda. So the CloudFormation template creates **only the role**, and the
customer applies CORS with one command:

```bash
aws s3api put-bucket-cors --bucket <BUCKET> --cors-configuration file://bucket-cors.json
```

This **replaces** the bucket's whole CORS configuration. A customer who already has rules must merge ours into theirs
first (`aws s3api get-bucket-cors`, add the rule, put the result). The rule:

```json
{ "CORSRules": [{
  "AllowedOrigins": ["https://<APP_ORIGIN>", "https://<SHARE_ORIGIN>"],
  "AllowedMethods": ["GET", "HEAD"],
  "AllowedHeaders": ["Range"],
  "ExposeHeaders": ["Content-Length", "Content-Range", "Content-Type"],
  "MaxAgeSeconds": 3600
}] }
```

Broker role (`infra/broker-trust.json`, `infra/broker-permissions.json`): the trust policy names the Vercel OIDC
provider and pins both claims, `aud` to `https://vercel.com/<VERCEL_TEAM_SLUG>` and `sub` to
`owner:<VERCEL_TEAM_SLUG>:project:<VERCEL_WEB_PROJECT>:environment:production` or the same for
`<VERCEL_SHARE_PROJECT>` (the share server signs a report's media itself, `P1A-12`), so a preview deployment, or any other
project, cannot assume it. `<VERCEL_WEB_PROJECT>` and `<VERCEL_SHARE_PROJECT>` are the Vercel projects' names as Vercel
shows them, which need not be `web` and `share`. The issuer is the one of Vercel's **Team** issuer mode, `https://oidc.vercel.com/<VERCEL_TEAM_SLUG>`, which is
also the provider URL of the IAM OIDC identity provider (audience `https://vercel.com/<VERCEL_TEAM_SLUG>`). The broker's
only permission is `sts:AssumeRole` on `arn:aws:iam::*:role/hakemli-*`.

Source of these formats: Vercel, "Connect to Amazon Web Services (AWS)",
<https://vercel.com/docs/oidc/aws> (page dated 28 August 2026, read on 15 November 2026). If the Vercel team uses the
Global issuer mode instead, the provider URL is `https://oidc.vercel.com` and the condition keys change prefix; re-read that
page before applying. The app obtains the token itself (how is the app's choice; the page above documents Vercel's helper package) and hands
it to the connector through `getOidcToken`.

**Never delete and recreate the broker role.** A trust policy that names a role is stored by AWS against that role's
internal id, so a recreated role with the same name is a stranger to every customer's trust policy, and each customer
would have to save theirs again.

## Google Cloud Storage

D-041; `packages/connectors/src/gcsAccess.ts`, `gcsStorage.ts`, `gcsSourceFromEnv.ts`.

1. Our server gets a token allowed to act as **our reader service account** (`HAKEMLI_GCS_READER`): on a laptop from the
   operator's gcloud login (`HAKEMLI_GCS_SOURCE=adc`: the refresh token `gcloud auth application-default login` wrote,
   never a key file), in production from the hosting platform's OIDC token exchanged at Google's security token service
   for a federated token (`oidc-federation`, audience `HAKEMLI_GCP_WIF_AUDIENCE`, the workload identity provider).
2. With it, the IAM Credentials API gives a one-hour read-only token of the reader (`devstorage.read_only`) for listing
   and reading, and signs bytes with the reader's key (`signBlob`), which Google holds.
3. A link is a V4 signed GET (`GOOG4-RSA-SHA256`), path-style on `https://storage.googleapis.com/<bucket>/<key>`, with
   only `host` signed. It lives as long as it says (at most 3600 s): it does not depend on a token's lifetime.
4. The browser downloads the object straight from the bucket.

**The marker file.** Customers grant the same reader account, so the account can read many companies' buckets. Before
it reads or signs anything for a connection, the connector looks for `<prefix>/.hakemli-<externalId>` (an empty object,
core's `ownershipMarkerKey`) and refuses the connection without it (`source_refused`, detail `NoOwnershipMarker`). Only
someone who writes to the bucket can put it there, so typing a stranger's bucket into a connection reads nothing. A found
marker is trusted for ten minutes per connection, folder and external id; a missing one is looked for again next time.

What the customer runs (the console shows each command filled in):

```bash
gcloud storage buckets add-iam-policy-binding gs://<BUCKET> --member=serviceAccount:<HAKEMLI_GCS_READER> --role=roles/storage.objectViewer
touch hakemli-owner
gcloud storage cp hakemli-owner gs://<BUCKET>/<PREFIX>/.hakemli-<EXTERNAL_ID>
gcloud storage buckets update gs://<BUCKET> --cors-file=hakemli-gcs-cors.json
```

The CORS rule in Google's form: `[{ "origin": [<app>, <share>], "method": ["GET", "HEAD"], "responseHeader":
["Content-Type", "Content-Length", "Content-Range", "Range"], "maxAgeSeconds": 3600 }]`. Like S3's command, it replaces
the bucket's whole CORS configuration. Storage Object Viewer is a bucket-wide grant (listing is a bucket permission); the
connector reads and signs only under the folder, and a customer may narrow the grant with an IAM condition of their own.

Every call to Google is plain https of our own, bounded (15 s), redirects refused; an error carries a closed code and a
`detail` naming the step (`GcpUserToken.400`, `GcpImpersonation.403`, `Http404`), never a token or an answer's text.
`HAKEMLI_GCS_SOURCE` is optional: without it Google Cloud Storage connections fail by name (`not_configured`) and S3 works
as before; with neither source the connector is not built at all.

## Connection check

`checkConnection(connection, { origins })` runs these in order, stops at the first failure and reports it by name. The
result is `{ ok: true, sampleKey, passed, skipped }` or `{ ok: false, failed, code, reason, passed }`. `reason` is one
plain English sentence for developers and logs (it may name an origin or a permission, never a URL or secret); the UI
maps `code` to its own catalog text.

| Check | Failure `code` | Failure message says |
|---|---|---|
| `credentials`: obtain credentials | `trust_or_external_id` | The customer role could not be assumed: trust policy or external id is wrong |
| | `credentials_unavailable` | The credential source could not provide credentials (our configuration, or a refused connection) |
| | `not_configured` | This server has no credential source for the connection's cloud |
| `ownership` (Google Cloud Storage only): the marker file is in the folder | `ownership_missing` | The marker named after the external id is not there |
| | `get_denied` | Our reader may not read the bucket's objects at all |
| `list`: list up to 100 keys under the prefix | `wrong_region` | The bucket is in another region than the connection says |
| | `list_denied` | `s3:ListBucket` missing or prefix wrong |
| | `prefix_empty` | No non-empty object under the prefix |
| | `upstream_failed` | The storage service failed in another way (also used by `get_object`) |
| `get_object`: read the first bytes of the sample | `get_denied` | `s3:GetObject` missing (or a KMS key blocks it) |
| `signed_link`: GET the signed link with `Range: bytes=0-0` | `link_blocked` | Bucket policy, network rule or encryption blocks it |
| `cors`: `OPTIONS` preflight from each origin | `cors_missing` | CORS rule missing for that origin |
| `content_type`: `Content-Type` is a media type | `content_type_wrong` | Missing, `binary/octet-stream` or `application/octet-stream` |
| `range`: the GET returned 206 with `Content-Range` | `range_unsupported` | Range requests not honoured |

The sample object is the first non-empty key with a media extension (mp4, webm, mov, m4v, png, jpg, jpeg, webp, gif,
avif, mp3, wav, m4a, ogg, flac, txt, json) among the first 100; otherwise the first non-empty key, in which case
`content_type` is reported under `skipped`. `cors` is skipped when no origin is given. Signed links are fetched only when
they are `https` and on the connection's cloud (an `*.amazonaws.com` host for S3, exactly `storage.googleapis.com` for
Google Cloud Storage), and redirects are not followed. For Google Cloud Storage the fixes name Google's permissions
(Storage Object Viewer); `wrong_region` does not occur.

## Media route

`GET /api/media?ctx=connection:<id>&key=<storage key>` (a member) or `ctx=task:<id>&key=<storage key>&source=<connection
id>` (the desk) in `apps/web` (`lib/media.ts`, wired in `app/api/media`). A member's page asks under the connection the
file is in (the part's, D-040); the desk names that connection as `source`, since two files of one task may share a key
in two buckets.

| Step | Rule |
|---|---|
| Session | No session: 401. The middleware answers first; the route checks again |
| Input | `ctx` must be a known context (`connection:<uuid>` or `task:<uuid>`), `key` a relative key by `isValidStorageKey`, and `source`, when given, a connection id: else 400 |
| Budget | 600 requests a minute per person: else 429 with `Retry-After` |
| Permission | Under a connection, `console_media_grant(connection, [key])` decides: a member may read keys under their organization's connection prefix, which covers every item of the connection's datasets. Under a task, `desk_media_grant(task, key, source)` decides for each key: only a part the desk shows of a task issued to the caller (P1A-09), signed with that part's connection; two parts with the same key in two connections are granted only with `source`. Not a member, no such connection or task, a key outside what is allowed: one answer, 404 |
| Sign | No credential source, or signing fails: 503, with one log line holding the event, the connection id and the connector's error code, never a URL or a key |
| Answer | 302 to a link valid for 900 s, `Cache-Control: private, max-age=300` (the cached redirect dies before the link does) |

`POST /api/media/sign` with `{ ctx, keys, source? }` (one to a hundred keys) answers `{ expiresIn: 900, links: { <key>: <url> } }` with
the permitted keys only, so a page can load the next files ahead. One answer signs with one connection: on the desk,
the keys of `source`, or of the first permitted key's connection. Same checks and answers; 60 requests a minute.

- The budgets live in each server instance's memory (`createRateLimiter` in `core`): they stop one person hammering
  one instance, not a crowd across many. A shared store comes when there is traffic to need it.
- The page shows a file with a plain `<img>`, `<video>` or `<audio>` pointed at `/api/media`. Next's image optimiser is
  never used for customer media: it would fetch the file through our server.
- The content security policy allows images, media and fetches from `https://*.amazonaws.com` (the desk reads a text
  part's or a sound's bytes to show it): the redirect lands on
  `https://<bucket>.s3.<region>.amazonaws.com`, a host learned per organization, and a policy is set before the page
  knows which organization it shows.

### On the share origin

`GET /r/<token>/m/<storage key>` in `apps/share` (`lib/share.ts`, `P1A-12`, D-036) is the same route for a share link:
no session, the link's secret instead. A key that is not a plain key: 400 before anything is asked. A malformed secret,
or a key not on the report's list (`report_media`), or a link that is unknown, revoked or expired: 404
(`share_media_ok`). 600 requests a minute per link: else 429. Signed through the same connector and credential source as
the app, a link valid for 900 s, the redirect cached for 300 s; no source or a refused signature: 503. The report page's
policy allows media and pictures only from the share origin and its buckets' hosts.

The security of a customer's bucket rests on the broker principal, not on secrecy of the role name or the external id.

## In the console

Data > Connections (`/c/<org>/data/connections`): any member sees the connections and their state; editors and up add,
change and remove them and run the check.

- Adding asks for a name, the bucket, its region and the folder. The database makes the external id.
- The connection's page has the check (seven steps, the failure by name with what to do, from the catalog), a file
  preview by path, and the setup for the customer's developer: the template to download (served without an account
  at `/connect/hakemli-customer-role.yaml`, kept equal to `infra/customer-role.cfn.yaml` by a test), the
  `aws cloudformation deploy` command with the connection filled in and every value shell-quoted (`roleCommand` in
  `core`), the CORS rule with our origins and its command, and a field for the role address that comes back.
- `POST /api/connections/<id>/check` runs the check with our credentials and stores the result for editors and up
  (10 a minute per person; from our own pages only). The stored result is what the member's request reported: it is
  shown to people and trusted for nothing. Without a credential source the check fails by name (`not_configured`).
- Data > Datasets (`/c/<org>/data/datasets`) previews items through the same route: text inline, files as plain
  `<img>`, `<video>` and `<audio>` pointed at `/api/media` with the dataset's connection as context.
- An import from the bucket (`POST /api/datasets/<id>/imports`, then `POST /api/imports/<id>/step` until done) reads the
  manifest with our credentials: a `head` for its size, then one `readRange` of at most 1 MiB per step. Editors and up,
  from our own pages only, 300 steps a minute per person; the role is checked before the bucket is touched. A manifest
  that is gone or refused closes the import; a passing upstream failure leaves it open for the browser to ask again.
  Log lines carry the import id and the connector's code, never a key (D-024).
- The connector is built once per server bundle from `HAKEMLI_BUCKET_SOURCE` (`apps/web/lib/bucket.ts`). The OIDC token
  comes from the `x-vercel-oidc-token` request header, or `VERCEL_OIDC_TOKEN` (this is how Vercel documents it;
  unproven until H-05).

## Rules

- A study can sign only keys of items on its own task list. The rest of the bucket is closed even to a valid session.
- The database stores paths and metadata, never file contents (inline text parts are the exception, by design).
- We never copy customer objects into our storage. Blind studies that need neutral file names are solved on the
  customer's side (`../product/content-model.md`).
- Download traffic is billed to the customer's bucket. Study setup shows an estimate.
- `readRange` is capped at 8 MiB per call. It exists for the connection check and for reading manifests (1 MiB a
  step); it is never a way to carry media through our servers. A manifest's bytes pass through our server only while a
  step parses them and are not kept; the items' paths and inline texts are what the database stores.
- The gate tests mock AWS. `pnpm --filter @hakemli/connectors test:local` runs against a real development bucket
  through an SSO profile: it signs and fetches one object and runs the whole connection check, which is the only proof
  that the runtime's `fetch` sends the `Origin` and preflight headers the CORS check relies on.
- The package raises one `ConnectorError` with a closed `code`. No message, `cause` or thrown value contains a signed
  URL, a key, a secret, a session token, the OIDC token or the external id, and the package does not log; callers do.

## Other clouds

| Cloud | When | Customer does | We store |
|---|---|---|---|
| Google Cloud Storage | Phase 1a (`P1A-17`, D-040, D-041): built | Grants Storage Object Viewer on the bucket to our reader account and puts the marker file in the folder | Bucket, prefix |
| Azure Blob Storage | Phase 3 | Consents to our multi-tenant app and assigns Storage Blob Data Reader on the container | Tenant id, account, container, prefix |

Each is a new credential source and signer behind the same connector interface.
