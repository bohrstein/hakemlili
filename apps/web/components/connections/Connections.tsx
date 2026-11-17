'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { folderAddress, hasRole } from '@hakemli/core';
import { DbError, listConnections, saveConnection, type ConnectionInput, type ConnectionRecord, type Membership } from '@hakemli/db';
import { Button, EmptyState, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';
import { ConnectionForm } from './ConnectionForm';
import { ConnectionStatus } from './ConnectionStatus';

// A key's name, the same in every language.
const ADD_KEY = 'N';

/** The connections of an organization. Any member may look; editors and up add one. */
export function Connections({ org, initial }: { org: Membership; initial: ConnectionRecord[] }) {
  const t = useTranslations('connections');
  const tError = useTranslations('errors');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const edits = hasRole(org.role, 'editor');
  const [adding, setAdding] = useState(false);

  const connections = useQuery({ queryKey: ['connections', org.id], queryFn: () => listConnections(browserSupabase(), org.id), initialData: initial });

  const create = useMutation({
    mutationFn: (input: ConnectionInput) => saveConnection(browserSupabase(), org.id, input),
    onSuccess: (id) => {
      toast.show({ title: t('detail.done.created'), tone: 'good' });
      router.push(orgPath(org.slug, 'data', 'connections', id));
    },
  });

  // A taken name is about connections, not the general sentence for a conflict.
  const saveProblem = (error: unknown) => {
    const code = error instanceof DbError ? error.code : 'unavailable';
    return code === 'conflict' ? t('form.problems.taken') : tError(code);
  };

  useKey(ADD_KEY, () => setAdding(true), edits);

  const addButton = edits && (
    <Button variant="primary" kbd={ADD_KEY} onClick={() => setAdding(true)}>
      {t('add')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <p className="max-w-[62ch] text-base text-muted">{t('lead', { org: org.name })}</p>
        </div>
        {connections.data.length > 0 && addButton}
      </div>

      {connections.data.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} action={addButton || undefined} />
      ) : (
        <Table label={t('table.label')}>
          <THead>
            <TR>
              <TH>{t('table.name')}</TH>
              <TH>{t('table.place')}</TH>
              <TH>{t('table.status')}</TH>
              <TH>{t('table.checked')}</TH>
            </TR>
          </THead>
          <TBody>
            {connections.data.map((connection) => (
              <TR key={connection.id}>
                <TD className="font-medium">
                  <Link href={orgPath(org.slug, 'data', 'connections', connection.id)} className="rounded-sm underline-offset-4 hover:underline">
                    {connection.name}
                  </Link>
                </TD>
                <TD className="font-mono text-[0.8125rem] text-muted">
                  {folderAddress(connection)}
                </TD>
                <TD>
                  <ConnectionStatus check={connection.lastCheck} />
                </TD>
                <TD className="text-muted">{connection.checkedAt ? format.dateTime(new Date(connection.checkedAt), { dateStyle: 'medium', timeStyle: 'short' }) : ''}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {edits && (
        <ConnectionForm
          open={adding}
          mode="create"
          busy={create.isPending}
          problem={create.isError ? saveProblem(create.error) : null}
          onClose={() => {
            setAdding(false);
            create.reset();
          }}
          onSubmit={(input) => create.mutate(input)}
        />
      )}
    </div>
  );
}
