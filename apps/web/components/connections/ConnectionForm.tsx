'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { COMMON_REGIONS, STORAGE_PROVIDERS, isValidBucketName, isValidPrefix, isValidRegion, normalisePrefix, type StorageProvider } from '@hakemli/core';
import type { ConnectionInput } from '@hakemli/db';
import { Button, Dialog, Field, Input, Select } from '@hakemli/ui';

type Problem = 'name' | 'bucket' | 'region' | 'prefix';

const DEFAULT_REGION = 'eu-central-1';
const EMPTY: ConnectionInput = { provider: 's3', name: '', bucket: '', region: DEFAULT_REGION, prefix: '', roleArn: null };

/**
 * Checks a connection with the rules the database applies again (packages/core/src/connectionRules.ts): the bucket by
 * its cloud's names, and a region for S3 only (D-041).
 */
export function connectionProblems(input: ConnectionInput): Problem[] {
  const problems: Problem[] = [];
  const provider = input.provider ?? 's3';
  const name = input.name.trim();
  if (name.length === 0 || name.length > 80) problems.push('name');
  if (!isValidBucketName(input.bucket.trim().toLowerCase(), provider)) problems.push('bucket');
  if (provider === 's3' && !isValidRegion(input.region ?? '')) problems.push('region');
  if (!isValidPrefix(input.prefix)) problems.push('prefix');
  return problems;
}

/**
 * The fields of a connection, in a dialog: to add one, or to change one. `problem` is what the database said about the
 * last attempt, already put into words by the caller. The cloud is chosen when the connection is added and stays.
 */
export function ConnectionForm({
  open,
  mode,
  initial,
  busy,
  problem,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  initial?: ConnectionInput;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onSubmit: (input: ConnectionInput) => void;
}) {
  const t = useTranslations('connections.form');
  const tCommon = useTranslations('common');
  const [value, setValue] = useState<ConnectionInput>(initial ?? EMPTY);
  const [shown, setShown] = useState<Problem[]>([]);

  // Opened again: start from what is saved, not from the last attempt.
  useEffect(() => {
    if (open) {
      setValue(initial ?? EMPTY);
      setShown([]);
    }
  }, [open, initial]);

  const provider: StorageProvider = value.provider ?? 's3';
  const region = value.region ?? DEFAULT_REGION;
  const regions: string[] = COMMON_REGIONS.includes(region as (typeof COMMON_REGIONS)[number]) ? [...COMMON_REGIONS] : [region, ...COMMON_REGIONS];
  const error = (field: Problem) => (shown.includes(field) ? t(field === 'bucket' && provider === 'gcs' ? 'problems.bucketGcs' : `problems.${field}`) : undefined);

  function choose(next: StorageProvider) {
    // Google Cloud Storage has no region; S3 starts again from the nearest one.
    setValue({ ...value, provider: next, region: next === 'gcs' ? null : (value.region ?? DEFAULT_REGION) });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const problems = connectionProblems(value);
    setShown(problems);
    if (problems.length > 0) return;
    onSubmit({ ...value, provider, region: provider === 'gcs' ? null : region, name: value.name.trim(), bucket: value.bucket.trim().toLowerCase(), prefix: normalisePrefix(value.prefix) });
  }

  return (
    <Dialog open={open} onClose={onClose} title={mode === 'create' ? t('createTitle') : t('editTitle')} description={t('description')} closeLabel={tCommon('close')}>
      <form method="post" noValidate onSubmit={submit} className="flex flex-col gap-5">
        <Field label={t('name')} error={error('name')}>
          <Input autoFocus required maxLength={80} value={value.name} disabled={busy} onChange={(event) => setValue({ ...value, name: event.target.value })} />
        </Field>
        <Field label={t('cloud')} hint={mode === 'edit' ? t('cloudFixed') : undefined}>
          <Select value={provider} disabled={busy || mode === 'edit'} onChange={(event) => choose(event.target.value as StorageProvider)}>
            {STORAGE_PROVIDERS.map((cloud) => (
              <option key={cloud} value={cloud}>
                {t(`clouds.${cloud}`)}
              </option>
            ))}
          </Select>
        </Field>
        <div className={provider === 's3' ? 'grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1fr)_11rem]' : 'grid grid-cols-1 gap-5'}>
          <Field label={t('bucket')} error={error('bucket')}>
            <Input required autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value.bucket} disabled={busy} onChange={(event) => setValue({ ...value, bucket: event.target.value })} className="font-mono" />
          </Field>
          {provider === 's3' && (
            <Field label={t('region')} error={error('region')}>
              <Select value={region} disabled={busy} onChange={(event) => setValue({ ...value, region: event.target.value })}>
                {regions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Field label={t('prefix')} hint={t('prefixHint')} error={error('prefix')}>
          <Input required autoCapitalize="none" autoCorrect="off" spellCheck={false} value={value.prefix} disabled={busy} onChange={(event) => setValue({ ...value, prefix: event.target.value })} className="font-mono" />
        </Field>
        {problem && (
          <p role="alert" className="text-[0.8125rem] text-bad">
            {problem}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            {mode === 'create' ? t('create') : t('save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
