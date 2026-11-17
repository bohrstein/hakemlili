'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { DbError, createKey, listKeys, revokeKey, type DbErrorCode, type KeyRole, type Membership, type OrgKey } from '@hakemli/db';
import { Button, CodeBlock, Dialog, EmptyState, Field, Input, Select, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';

// A key's name, the same in every language.
const CREATE_KEY = 'N';
const ROLES: readonly KeyRole[] = ['viewer', 'editor'];
const NAME_MAX = 80;
const LIMIT_MAX = 100_000;
const LIMIT_DEFAULT = 1000;

const codeOf = (error: unknown): DbErrorCode => (error instanceof DbError ? error.code : 'unavailable');

/**
 * The organization's keys for the command line and coding agents (D-044). A key acts as a member with the role it was
 * given, within a day's budget of calls. It is shown once, when it is made; the database keeps only its hash.
 */
export function Keys({ org, initialKeys, apiAddress }: { org: Membership; initialKeys: OrgKey[]; apiAddress: string }) {
  const t = useTranslations('keys');
  const tRole = useTranslations('roles');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const toast = useToast();
  const queries = useQueryClient();

  const [creating, setCreating] = useState(false);
  const [made, setMade] = useState<{ name: string; key: string } | null>(null);
  const [revoking, setRevoking] = useState<OrgKey | null>(null);

  const keys = useQuery({ queryKey: ['keys', org.id], queryFn: () => listKeys(browserSupabase(), org.id), initialData: initialKeys });
  const refresh = () => queries.invalidateQueries({ queryKey: ['keys', org.id] });

  const create = useMutation({
    mutationFn: (input: { name: string; role: KeyRole; dailyLimit: number }) => createKey(browserSupabase(), org.id, input),
    onSuccess: ({ key }, { name }) => {
      setMade({ name, key });
      return refresh();
    },
  });

  const revoke = useMutation({
    mutationFn: (key: OrgKey) => revokeKey(browserSupabase(), key.id),
    onSuccess: (_, key) => {
      setRevoking(null);
      toast.show({ title: t('done.revoked', { name: key.name }) });
      return refresh();
    },
    onError: (error) => {
      setRevoking(null);
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    },
  });

  const open = () => {
    create.reset();
    setMade(null);
    setCreating(true);
  };
  // Closing forgets the key: it is never on the screen again.
  const close = () => {
    setCreating(false);
    setMade(null);
    create.reset();
  };

  useKey(CREATE_KEY, open, !creating);

  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });
  const moment = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex flex-col gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <p className="max-w-[64ch] text-base text-muted">{t('lead', { org: org.name })}</p>
        </div>
        <Button variant="primary" kbd={CREATE_KEY} onClick={open}>
          {t('create')}
        </Button>
      </div>

      {keys.data.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} />
      ) : (
        <Table label={t('table.label')}>
          <THead>
            <TR>
              <TH>{t('table.name')}</TH>
              <TH>{t('table.role')}</TH>
              <TH>{t('table.today')}</TH>
              <TH>{t('table.lastUsed')}</TH>
              <TH>{t('table.createdBy')}</TH>
              <TH>
                <span className="sr-only">{t('table.actions')}</span>
              </TH>
            </TR>
          </THead>
          <TBody>
            {keys.data.map((key) => {
              const live = key.revokedAt === null;
              return (
                <TR key={key.id} className={live ? undefined : 'text-muted'}>
                  <TD>
                    <div className="flex flex-col gap-0.5">
                      <span className={live ? 'font-medium text-ink' : 'font-medium'}>{key.name}</span>
                      <span className="font-mono text-[0.8125rem] text-muted">{key.prefix}</span>
                    </div>
                  </TD>
                  <TD className="text-muted">{tRole(key.role)}</TD>
                  <TD className="tabular-nums text-muted">{t('table.used', { used: format.number(key.usedToday), limit: format.number(key.dailyLimit) })}</TD>
                  <TD className="text-muted">{key.lastUsedAt ? moment(key.lastUsedAt) : t('table.never')}</TD>
                  <TD className="text-muted">
                    <div className="flex flex-col gap-0.5">
                      <span>{key.createdBy ?? t('table.unknown')}</span>
                      <span className="text-[0.8125rem]">{day(key.createdAt)}</span>
                    </div>
                  </TD>
                  <TD className="text-right">
                    {live ? (
                      <Button variant="ghost" size="sm" onClick={() => setRevoking(key)}>
                        {t('revoke')}
                      </Button>
                    ) : (
                      <span className="text-sm whitespace-nowrap">{t('table.revokedOn', { date: day(key.revokedAt ?? key.createdAt) })}</span>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="type-heading text-ink">{t('use.title')}</h2>
        <p className="max-w-[70ch] text-sm text-muted">{t('use.body')}</p>
        <CodeBlock
          className="max-w-3xl"
          label={t('use.example')}
          copyLabel={t('copy')}
          code={`curl -H "Authorization: Bearer $HAKEMLI_KEY" ${apiAddress}/whoami`}
          onCopied={() => toast.show({ title: t('done.copied') })}
        />
      </section>

      {made ? (
        <Dialog
          open={creating}
          onClose={close}
          title={t('madeDialog.title', { name: made.name })}
          description={t('madeDialog.description')}
          closeLabel={tCommon('close')}
          footer={
            <Button variant="primary" onClick={close}>
              {t('madeDialog.done')}
            </Button>
          }
        >
          <CodeBlock label={t('madeDialog.key')} copyLabel={t('copy')} code={made.key} onCopied={() => toast.show({ title: t('done.keyCopied') })} />
        </Dialog>
      ) : (
        <CreateDialog
          open={creating}
          busy={create.isPending}
          problem={create.isError ? tError(codeOf(create.error)) : null}
          onClose={close}
          onSubmit={(input) => create.mutate(input)}
        />
      )}

      <Dialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={t('revokeDialog.title', { name: revoking?.name ?? '' })}
        description={t('revokeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoking(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={revoke.isPending} onClick={() => revoking && revoke.mutate(revoking)}>
              {t('revokeDialog.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}

function CreateDialog({ open, busy, problem, onClose, onSubmit }: { open: boolean; busy: boolean; problem: string | null; onClose: () => void; onSubmit: (input: { name: string; role: KeyRole; dailyLimit: number }) => void }) {
  const t = useTranslations('keys.createDialog');
  const tRole = useTranslations('roles');
  const tCommon = useTranslations('common');
  const [name, setName] = useState('');
  const [role, setRole] = useState<KeyRole>('viewer');
  const [limit, setLimit] = useState(String(LIMIT_DEFAULT));
  const [wrong, setWrong] = useState<{ name: boolean; limit: boolean }>({ name: false, limit: false });

  // Closed, however it was closed: the next key starts from an empty form.
  useEffect(() => {
    if (open) return;
    setName('');
    setRole('viewer');
    setLimit(String(LIMIT_DEFAULT));
    setWrong({ name: false, limit: false });
  }, [open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const dailyLimit = Number(limit);
    const check = { name: trimmed.length === 0 || trimmed.length > NAME_MAX, limit: !Number.isInteger(dailyLimit) || dailyLimit < 1 || dailyLimit > LIMIT_MAX };
    setWrong(check);
    if (check.name || check.limit) return;
    onSubmit({ name: trimmed, role, dailyLimit });
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('title')} description={t('description')} closeLabel={tCommon('close')}>
      <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Field label={t('name')} hint={t('nameHint')} error={wrong.name ? t('nameWrong') : (problem ?? undefined)}>
          <Input autoComplete="off" autoFocus required maxLength={NAME_MAX} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t('role')} hint={t('roleHint')}>
          <Select value={role} disabled={busy} onChange={(event) => setRole(event.target.value as KeyRole)}>
            {ROLES.map((option) => (
              <option key={option} value={option}>
                {tRole(option)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('limit')} hint={t('limitHint', { max: LIMIT_MAX })} error={wrong.limit ? t('limitWrong', { max: LIMIT_MAX }) : undefined}>
          <Input type="number" inputMode="numeric" min={1} max={LIMIT_MAX} step={1} required value={limit} disabled={busy} onChange={(event) => setLimit(event.target.value)} />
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
