'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { folderAddress, hasRole, type StorageProvider } from '@hakemli/core';
import { DbError, createDataset, listDatasets, type DatasetSummary, type Membership } from '@hakemli/db';
import { Button, Dialog, EmptyState, Field, InfoPopover, Input, Select, TBody, TD, TH, THead, TR, Table, buttonClass, useToast } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { ImportStatus } from './ImportStatus';

// A key's name, the same in every language.
const CREATE_KEY = 'N';
const NAME_LENGTH = 80;

/** A connection a dataset may read from, with its cloud: an address is `s3://` or `gs://` by it. */
export type ConnectionChoice = { id: string; name: string; provider: StorageProvider; bucket: string; prefix: string };

/** The datasets of an organization. Any member may look; editors and up create one on a connection. */
export function Datasets({ org, initial, connections }: { org: Membership; initial: DatasetSummary[]; connections: ConnectionChoice[] }) {
  const t = useTranslations('datasets');
  const tCommon = useTranslations('common');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const edits = hasRole(org.role, 'editor');
  const [creating, setCreating] = useState(false);

  const datasets = useQuery({ queryKey: ['datasets', org.id], queryFn: () => listDatasets(browserSupabase(), org.id), initialData: initial });

  const create = useMutation({
    mutationFn: ({ connectionId, name }: { connectionId: string; name: string }) => createDataset(browserSupabase(), org.id, connectionId, name),
    onSuccess: (id) => {
      toast.show({ title: t('create.done'), tone: 'good' });
      router.push(orgPath(org.slug, 'data', 'datasets', id));
    },
  });

  const canCreate = edits && connections.length > 0;
  useKey(CREATE_KEY, () => setCreating(true), canCreate);

  const createButton = canCreate && (
    <Button variant="primary" kbd={CREATE_KEY} onClick={() => setCreating(true)}>
      {t('add')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex items-center gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <InfoPopover label={tCommon('info')}>
            <p className="text-sm text-muted">{t('lead', { org: org.name })}</p>
          </InfoPopover>
        </div>
        {datasets.data.length > 0 && createButton}
      </div>

      {datasets.data.length === 0 ? (
        connections.length === 0 ? (
          <EmptyState
            title={t('noConnection.title')}
            body={t('noConnection.body')}
            action={
              <Link href={orgPath(org.slug, 'data', 'connections')} className={buttonClass({ variant: edits ? 'primary' : 'secondary' })}>
                {t('noConnection.action')}
              </Link>
            }
          />
        ) : (
          <EmptyState title={t('empty.title')} body={t('empty.body')} action={createButton || undefined} />
        )
      ) : (
        <Table label={t('table.label')}>
          <THead>
            <TR>
              <TH>{t('table.name')}</TH>
              <TH>{t('table.connection')}</TH>
              <TH numeric>{t('table.items')}</TH>
              <TH>{t('table.lastImport')}</TH>
            </TR>
          </THead>
          <TBody>
            {datasets.data.map((dataset) => (
              <TR key={dataset.id}>
                <TD className="font-medium">
                  <Link href={orgPath(org.slug, 'data', 'datasets', dataset.id)} className="rounded-sm underline-offset-4 hover:underline">
                    {dataset.name}
                  </Link>
                </TD>
                <TD className="text-muted">{dataset.connectionName}</TD>
                <TD numeric>{format.number(dataset.itemCount)}</TD>
                <TD>
                  {dataset.lastImport ? (
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <ImportStatus status={dataset.lastImport.status} />
                      <span className="text-muted">{format.dateTime(new Date(dataset.lastImport.startedAt), { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </span>
                  ) : (
                    <span className="text-muted">{t('table.never')}</span>
                  )}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {canCreate && (
        <CreateDialog
          open={creating}
          connections={connections}
          busy={create.isPending}
          problem={create.isError ? tError(create.error instanceof DbError ? create.error.code : 'unavailable') : null}
          onClose={() => {
            setCreating(false);
            create.reset();
          }}
          onSubmit={(connectionId, name) => create.mutate({ connectionId, name })}
        />
      )}
    </div>
  );
}

function CreateDialog({
  open,
  connections,
  busy,
  problem,
  onClose,
  onSubmit,
}: {
  open: boolean;
  connections: ConnectionChoice[];
  busy: boolean;
  problem: string | null;
  onClose: () => void;
  onSubmit: (connectionId: string, name: string) => void;
}) {
  const t = useTranslations('datasets.create');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const [name, setName] = useState('');
  const [connectionId, setConnectionId] = useState(connections[0]?.id ?? '');
  const [shape, setShape] = useState(false);

  // Closed, however it was closed: the next dataset starts from an empty form.
  useEffect(() => {
    if (open) return;
    setName('');
    setConnectionId(connections[0]?.id ?? '');
    setShape(false);
  }, [open, connections]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > NAME_LENGTH || !connectionId) {
      setShape(true);
      return;
    }
    setShape(false);
    onSubmit(connectionId, trimmed);
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('title')} description={t('description')} closeLabel={tCommon('close')}>
      <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Field label={t('name')} error={shape ? tError('invalid') : (problem ?? undefined)}>
          <Input autoComplete="off" autoFocus required maxLength={NAME_LENGTH} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t('connection')}>
          <Select value={connectionId} disabled={busy} onChange={(event) => setConnectionId(event.target.value)}>
            {connections.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.name} · {folderAddress(connection)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {tCommon('cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={busy}>
            {t('submit')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
