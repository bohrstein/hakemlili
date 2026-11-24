'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import {
  CONNECTION_CHECKS,
  CORS_FILE,
  GCS_CORS_FILE,
  ROLE_OUTPUT_COMMAND,
  TEMPLATE_FILE,
  connectionChecks,
  corsCommand,
  corsRule,
  folderAddress,
  gcsCorsCommand,
  gcsCorsRule,
  gcsGrantCommand,
  gcsOwnershipCommand,
  hasRole,
  isValidRoleArn,
  roleCommand,
  type CheckFailure,
  type ConnectionCheckName,
} from '@hakemli/core';
import { DbError, getConnection, removeConnection, saveConnection, type ConnectionCheck, type ConnectionInput, type ConnectionRecord, type Membership } from '@hakemli/db';
import { Button, CheckCircleIcon, CodeBlock, Dialog, Field, Input, WarningCircleIcon, buttonClass, cn, useToast } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { ConnectionForm } from './ConnectionForm';
import { ConnectionStatus } from './ConnectionStatus';
import { MediaPreview } from './MediaPreview';

// A key's name, the same in every language.
const CHECK_KEY = 'K';
// The shape of a role address, shown as data: an example account, not a sentence.
const ROLE_ARN_EXAMPLE = 'arn:aws:iam::123456789012:role/hakemli-reader';

type StepState = 'passed' | 'failed' | 'skipped' | 'notReached';

// Failures whose fix names AWS's permissions: a Google Cloud Storage connection gets its own sentence (D-041).
const GCS_FIXES = new Set<CheckFailure>(['credentials_unavailable', 'list_denied', 'get_denied', 'link_blocked']);

/** Where each step of the check got to, from what the last check kept. */
export function stepStates(check: ConnectionCheck): Record<ConnectionCheckName, StepState> {
  const states = {} as Record<ConnectionCheckName, StepState>;
  for (const step of CONNECTION_CHECKS) {
    states[step] = check.passed.includes(step) ? 'passed' : check.skipped.includes(step) ? 'skipped' : check.failed === step ? 'failed' : 'notReached';
  }
  return states;
}

type CheckProblem = 'rate' | 'unavailable' | 'forbidden';

async function runCheck(id: string): Promise<ConnectionCheck> {
  const response = await fetch(`/api/connections/${id}/check`, { method: 'POST' });
  if (response.status === 429) throw new Error('rate');
  if (response.status === 403) throw new Error('forbidden');
  if (!response.ok) throw new Error('unavailable');
  return ((await response.json()) as { check: ConnectionCheck }).check;
}

const recordInput = (connection: ConnectionRecord): ConnectionInput => ({
  provider: connection.provider,
  name: connection.name,
  bucket: connection.bucket,
  region: connection.region,
  prefix: connection.prefix,
  roleArn: connection.roleArn,
});

/**
 * One connection: does it work, can a file be seen, and what the customer's developer must do. Editors and up change
 * it and run the check; every member may look and preview a file. The steps and the setup follow the connection's
 * cloud (D-041).
 */
export function ConnectionDetail({
  org,
  initial,
  brokerRoleArn,
  gcsReader,
  origins,
}: {
  org: Membership;
  initial: ConnectionRecord;
  brokerRoleArn: string | null;
  /** Our Google Cloud Storage reader account; null until it exists. */
  gcsReader: string | null;
  origins: string[];
}) {
  const t = useTranslations('connections.detail');
  const tForm = useTranslations('connections.form');
  const tError = useTranslations('errors');
  const tConnections = useTranslations('connections');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const queries = useQueryClient();
  const edits = hasRole(org.role, 'editor');
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const key = ['connection', initial.id];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await getConnection(browserSupabase(), initial.id)) ?? initial,
    initialData: initial,
  });
  const connection = query.data;

  const copied = () => toast.show({ title: t('done.copied') });
  const saveProblem = (error: unknown) => {
    const code = error instanceof DbError ? error.code : 'unavailable';
    if (code === 'conflict') return tForm('problems.taken');
    // A dataset reads from this place: the place stays, the rest may change.
    if (code === 'in_use') return tConnections('inUse');
    return tError(code);
  };

  const save = useMutation({
    mutationFn: (input: ConnectionInput) => saveConnection(browserSupabase(), org.id, { ...input, id: connection.id }),
    onSuccess: () => {
      toast.show({ title: t('done.saved'), tone: 'good' });
      setEditing(false);
      return Promise.all([queries.invalidateQueries({ queryKey: key }), queries.invalidateQueries({ queryKey: ['connections', org.id] })]);
    },
  });

  const check = useMutation({
    mutationFn: () => runCheck(connection.id),
    onSuccess: (result) => {
      queries.setQueryData<ConnectionRecord>(key, (current) => current && { ...current, lastCheck: result, checkedAt: new Date().toISOString() });
      toast.show({ title: t('done.checked') });
      return queries.invalidateQueries({ queryKey: key });
    },
  });

  const remove = useMutation({
    mutationFn: () => removeConnection(browserSupabase(), connection.id),
    onSuccess: () => {
      toast.show({ title: t('done.removed', { name: connection.name }) });
      router.push(orgPath(org.slug, 'data', 'connections'));
    },
    onError: (error) => {
      setRemoving(false);
      const code = error instanceof DbError ? error.code : 'unavailable';
      toast.show({ title: code === 'in_use' ? tConnections('inUse') : tError(code), tone: 'bad' });
    },
  });

  useKey(CHECK_KEY, () => check.mutate(), edits && !check.isPending);

  const last = connection.lastCheck;
  const states = last ? stepStates(last) : null;
  const checkProblem = check.isError ? ((check.error as Error).message as CheckProblem) : null;
  const gcs = connection.provider === 'gcs';
  const setup = { bucket: connection.bucket, region: connection.region ?? '', prefix: connection.prefix, externalId: connection.externalId, brokerRoleArn, origins };
  const gcsSetup = { bucket: connection.bucket, prefix: connection.prefix, externalId: connection.externalId, reader: gcsReader, origins };
  const stepLabel = (step: ConnectionCheckName) => (gcs && step === 'credentials' ? t('check.stepsGcs.credentials') : t(`check.steps.${step}`));
  const fixOf = (code: CheckFailure) => (gcs && GCS_FIXES.has(code) ? t(`failuresGcs.${code as 'list_denied'}`) : t(`failures.${code}.fix`));

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-4">
        <Link href={orgPath(org.slug, 'data', 'connections')} className="w-fit rounded-sm text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="type-title break-words text-ink">{connection.name}</h1>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="font-mono text-[0.8125rem] break-all text-muted">{folderAddress(connection)}</span>
              <span className="text-[0.8125rem] text-muted">{tForm(`clouds.${connection.provider}`)}</span>
              {connection.region && <span className="font-mono text-[0.8125rem] text-muted">{connection.region}</span>}
              <ConnectionStatus check={last} />
            </p>
          </div>
          {edits && (
            <Button onClick={() => setEditing(true)}>
              {t('edit')}
            </Button>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex max-w-[64ch] flex-col gap-1.5">
            <h2 className="type-heading text-ink">{t('check.title')}</h2>
            <p className="text-sm text-muted">{gcs ? t('check.leadGcs') : t('check.lead')}</p>
          </div>
          {edits && (
            <Button variant="primary" kbd={CHECK_KEY} loading={check.isPending} onClick={() => check.mutate()}>
              {t('check.run')}
            </Button>
          )}
        </div>
        {checkProblem && (
          <p role="alert" className="text-[0.8125rem] text-bad">
            {t(`check.problems.${checkProblem}`)}
          </p>
        )}
        {!last || !states ? (
          <p className="text-sm text-muted">{t('check.never')}</p>
        ) : (
          <div aria-live="polite" className="flex flex-col gap-4">
            {last.ok ? (
              <p className="flex items-center gap-2 text-sm font-medium text-good">
                <CheckCircleIcon aria-hidden weight="fill" className="size-4" />
                {t('check.ok')}
              </p>
            ) : (
              last.code && (
                <div className="flex gap-3 rounded-lg border border-bad/40 bg-bad/5 p-4">
                  <WarningCircleIcon aria-hidden weight="fill" className="mt-0.5 size-[1.125rem] shrink-0 text-bad" />
                  <div className="flex flex-col gap-1">
                    <p className="text-sm font-medium text-ink">{t(`failures.${last.code}.title`)}</p>
                    <p className="text-sm text-muted">{fixOf(last.code)}</p>
                  </div>
                </div>
              )
            )}
            {/* One column: the steps run in this order, and the list must read in it. */}
            <ol className="flex max-w-md flex-col">
              {connectionChecks(connection.provider).map((step) => (
                <li key={step} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-sm last:border-b-0">
                  <span className={states[step] === 'notReached' ? 'text-muted' : 'text-ink'}>{stepLabel(step)}</span>
                  <span
                    className={cn(
                      'shrink-0 text-[0.8125rem]',
                      states[step] === 'passed' && 'text-good',
                      states[step] === 'failed' && 'font-medium text-bad',
                      (states[step] === 'skipped' || states[step] === 'notReached') && 'text-muted',
                    )}
                  >
                    {t(`check.state.${states[step]}`)}
                  </span>
                </li>
              ))}
            </ol>
            {connection.checkedAt && <p className="text-[0.8125rem] text-muted">{t('check.at', { when: format.dateTime(new Date(connection.checkedAt), { dateStyle: 'medium', timeStyle: 'short' }) })}</p>}
          </div>
        )}
      </section>

      <MediaPreview connectionId={connection.id} prefix={connection.prefix} />

      <section className="flex flex-col gap-8">
        <div className="flex max-w-[64ch] flex-col gap-1.5">
          <h2 className="type-heading text-ink">{t('setup.title')}</h2>
          <p className="text-sm text-muted">{gcs ? t('setupGcs.lead') : t('setup.lead')}</p>
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-muted">{t('setup.externalId')}</span>
          <span className="font-mono text-[0.8125rem] break-all text-ink">{connection.externalId}</span>
        </p>

        {gcs ? (
          <ol className="flex flex-col gap-8">
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setupGcs.grant.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setupGcs.grant.body')}</p>
              <CodeBlock code={gcsGrantCommand(gcsSetup)} label={t('setupGcs.grant.title')} copyLabel={t('setup.copy')} onCopied={copied} />
              {!gcsReader && <p className="text-[0.8125rem] text-muted">{t('setupGcs.grant.readerMissing')}</p>}
            </li>
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setupGcs.marker.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setupGcs.marker.body')}</p>
              <CodeBlock code={gcsOwnershipCommand(gcsSetup)} label={t('setupGcs.marker.title')} copyLabel={t('setup.copy')} onCopied={copied} />
            </li>
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setupGcs.cors.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setupGcs.cors.body', { file: GCS_CORS_FILE })}</p>
              <CodeBlock code={gcsCorsRule(origins)} label={GCS_CORS_FILE} copyLabel={t('setup.copy')} onCopied={copied} />
              <CodeBlock code={gcsCorsCommand(gcsSetup)} label={t('setupGcs.cors.title')} copyLabel={t('setup.copy')} onCopied={copied} />
            </li>
          </ol>
        ) : (
          <ol className="flex flex-col gap-8">
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setup.role.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setup.role.body')}</p>
              <a href={`/connect/${TEMPLATE_FILE}`} download={TEMPLATE_FILE} className={buttonClass({ size: 'sm' }, 'w-fit')}>
                {t('setup.role.download')}
              </a>
              <CodeBlock code={roleCommand(setup)} label={t('setup.role.title')} copyLabel={t('setup.copy')} onCopied={copied} />
              {!brokerRoleArn && <p className="text-[0.8125rem] text-muted">{t('setup.role.brokerMissing')}</p>}
            </li>
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setup.cors.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setup.cors.body', { file: CORS_FILE })}</p>
              <CodeBlock code={corsRule(origins)} label={CORS_FILE} copyLabel={t('setup.copy')} onCopied={copied} />
              <CodeBlock code={corsCommand(setup)} label={t('setup.cors.title')} copyLabel={t('setup.copy')} onCopied={copied} />
            </li>
            <li className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{t('setup.roleArn.title')}</h3>
              <p className="max-w-[70ch] text-sm text-muted">{t('setup.roleArn.body')}</p>
              <CodeBlock code={ROLE_OUTPUT_COMMAND} label={t('setup.roleArn.title')} copyLabel={t('setup.copy')} onCopied={copied} />
              <RoleArnForm
                current={connection.roleArn}
                disabled={!edits}
                busy={save.isPending}
                problem={save.isError && !editing ? saveProblem(save.error) : null}
                onSave={(roleArn) => save.mutate({ ...recordInput(connection), roleArn })}
              />
            </li>
          </ol>
        )}
      </section>

      {edits && (
        <section className="flex flex-col items-start gap-3 border-t border-line pt-8">
          <Button variant="danger" onClick={() => setRemoving(true)}>
            {t('remove.button')}
          </Button>
        </section>
      )}

      {edits && (
        <ConnectionForm
          open={editing}
          mode="edit"
          initial={recordInput(connection)}
          busy={save.isPending}
          problem={save.isError && editing ? saveProblem(save.error) : null}
          onClose={() => {
            setEditing(false);
            save.reset();
          }}
          onSubmit={(input) => save.mutate({ ...input, roleArn: connection.roleArn })}
        />
      )}

      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t('remove.title', { name: connection.name })}
        description={t('remove.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(false)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>
              {t('remove.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}

function RoleArnForm({ current, disabled, busy, problem, onSave }: { current: string | null; disabled: boolean; busy: boolean; problem: string | null; onSave: (roleArn: string | null) => void }) {
  const t = useTranslations('connections.detail.setup.roleArn');
  const tForm = useTranslations('connections.form');
  const [value, setValue] = useState(current ?? '');
  const [shape, setShape] = useState(false);

  useEffect(() => setValue(current ?? ''), [current]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const arn = value.trim();
    if (arn !== '' && !isValidRoleArn(arn)) {
      setShape(true);
      return;
    }
    setShape(false);
    onSave(arn === '' ? null : arn);
  }

  return (
    <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field label={t('label')} className="min-w-0 flex-1" error={shape ? tForm('problems.roleArn', { example: ROLE_ARN_EXAMPLE }) : (problem ?? undefined)}>
        <Input value={value} disabled={disabled || busy} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(event) => setValue(event.target.value)} className="font-mono" />
      </Field>
      {!disabled && (
        <Button type="submit" loading={busy} disabled={value.trim() === (current ?? '')} className="sm:mb-px">
          {t('save')}
        </Button>
      )}
    </form>
  );
}
