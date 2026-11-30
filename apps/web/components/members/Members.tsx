'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import { INVITABLE_ROLES, assignableRoles, hasRole, type Role } from '@hakemli/core';
import {
  DbError,
  inviteMember,
  listInvites,
  listMembers,
  removeMember,
  revokeInvite,
  setMemberRole,
  type DbErrorCode,
  type Invite,
  type Member,
  type Membership,
} from '@hakemli/db';
import { Button, Dialog, Field, InfoPopover, Input, Select, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { looksLikeEmail, normaliseEmail } from '@/lib/login';
import { browserSupabase } from '@/lib/supabase/browser';
import { useKey } from '@/lib/useKey';

// A key's name, the same in every language.
const INVITE_KEY = 'N';

const codeOf = (error: unknown): DbErrorCode => (error instanceof DbError ? error.code : 'unavailable');

/**
 * The members of an organization and its open invitations. What a person may do here is decided by the database; the
 * screen only leaves out what would be refused anyway (docs/product/surfaces.md, "Roles in a company").
 */
export function Members({ org, myId, initialMembers, initialInvites, signInAddress }: { org: Membership; myId: string; initialMembers: Member[]; initialInvites: Invite[]; signInAddress: string }) {
  const t = useTranslations('members');
  const tRole = useTranslations('roles');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const now = useNow();
  const toast = useToast();
  const queries = useQueryClient();
  const manages = hasRole(org.role, 'admin');

  const [inviting, setInviting] = useState(false);
  const [leaving, setLeaving] = useState<Member | null>(null);

  const members = useQuery({ queryKey: ['members', org.id], queryFn: () => listMembers(browserSupabase(), org.id), initialData: initialMembers });
  const invites = useQuery({ queryKey: ['invites', org.id], queryFn: () => listInvites(browserSupabase(), org.id), initialData: initialInvites, enabled: manages });

  const refresh = () => Promise.all([queries.invalidateQueries({ queryKey: ['members', org.id] }), queries.invalidateQueries({ queryKey: ['invites', org.id] })]);
  const failed = (error: unknown) => toast.show({ title: tError(codeOf(error)), tone: 'bad' });

  const invite = useMutation({
    mutationFn: ({ email, role }: { email: string; role: Role; renewal?: boolean }) => inviteMember(browserSupabase(), org.id, email, role),
    onSuccess: (_, { email, renewal }) => {
      toast.show(renewal ? { title: t('done.renewed'), tone: 'good' } : { title: t('done.invited'), description: t('done.invitedBody', { email }), tone: 'good' });
      setInviting(false);
      return refresh();
    },
    // In the dialog the refusal is shown at the field; a renewal has no dialog.
    onError: (error, { renewal }) => {
      if (renewal) failed(error);
    },
  });

  const revoke = useMutation({
    mutationFn: (email: string) => revokeInvite(browserSupabase(), org.id, email),
    onSuccess: () => {
      toast.show({ title: t('done.revoked') });
      return refresh();
    },
    onError: failed,
  });

  const changeRole = useMutation({
    mutationFn: ({ member, role }: { member: Member; role: Role }) => setMemberRole(browserSupabase(), org.id, member.userId, role),
    onSuccess: () => {
      toast.show({ title: t('done.role'), tone: 'good' });
      return refresh();
    },
    onError: (error) => {
      failed(error);
      // Put the select back on what the database still says.
      return refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (member: Member) => removeMember(browserSupabase(), org.id, member.userId),
    onSuccess: (_, member) => {
      setLeaving(null);
      if (member.userId === myId) {
        // No longer a member here: the front door decides where to go.
        window.location.assign('/');
        return;
      }
      toast.show({ title: t('done.removed', { email: member.email }) });
      return refresh();
    },
    onError: (error) => {
      setLeaving(null);
      failed(error);
    },
  });

  useKey(INVITE_KEY, () => setInviting(true), manages);

  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="flex items-center gap-2">
          <h1 className="type-title text-ink">{t('title')}</h1>
          <InfoPopover label={tCommon('info')}>
            <p className="text-sm text-muted">{t('lead', { org: org.name })}</p>
          </InfoPopover>
        </div>
        {manages && (
          <Button variant="primary" kbd={INVITE_KEY} onClick={() => setInviting(true)}>
            {t('invite')}
          </Button>
        )}
      </div>

      <Table label={t('table.label')}>
        <THead>
          <TR>
            <TH>{t('table.email')}</TH>
            <TH>{t('table.role')}</TH>
            <TH>{t('table.joined')}</TH>
            <TH>
              <span className="sr-only">{t('table.actions')}</span>
            </TH>
          </TR>
        </THead>
        <TBody>
          {members.data.map((member) => {
            const self = member.userId === myId;
            const roles = assignableRoles(org.role, member.role);
            // An admin may not remove an owner; anyone may leave.
            const removable = self || (manages && (member.role !== 'owner' || org.role === 'owner'));
            return (
              <TR key={member.userId}>
                <TD className="font-medium">
                  {member.email}
                  {self && <span className="ml-2 font-normal text-muted">{t('table.you')}</span>}
                </TD>
                <TD>
                  {roles.length > 1 ? (
                    <div className="w-36">
                      <Select
                        aria-label={t('table.roleOf', { email: member.email })}
                        value={member.role}
                        disabled={changeRole.isPending}
                        onChange={(event) => changeRole.mutate({ member, role: event.target.value as Role })}
                        className="h-9"
                      >
                        {roles.map((role) => (
                          <option key={role} value={role}>
                            {tRole(role)}
                          </option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <span className="text-muted">{tRole(member.role)}</span>
                  )}
                </TD>
                <TD className="text-muted">{day(member.joinedAt)}</TD>
                <TD className="text-right">
                  {removable && (
                    <Button variant="ghost" size="sm" onClick={() => setLeaving(member)}>
                      {self ? t('leave') : t('remove')}
                    </Button>
                  )}
                </TD>
              </TR>
            );
          })}
        </TBody>
      </Table>

      {manages && (
        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 className="type-heading text-ink">{t('invites.title')}</h2>
            <p className="max-w-[70ch] text-sm text-muted">{t('invites.lead')}</p>
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-muted">{t('invites.signInAddress')}</span>
            <span className="font-mono text-[0.8125rem] text-ink">{signInAddress}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                void navigator.clipboard.writeText(signInAddress).then(() => toast.show({ title: t('done.copied') }));
              }}
            >
              {t('invites.copy')}
            </Button>
          </p>
          {invites.data.length === 0 ? (
            <p className="text-sm text-muted">{t('invites.empty')}</p>
          ) : (
            <Table label={t('invites.label')}>
              <THead>
                <TR>
                  <TH>{t('table.email')}</TH>
                  <TH>{t('table.role')}</TH>
                  <TH>{t('invites.expires')}</TH>
                  <TH>
                    <span className="sr-only">{t('table.actions')}</span>
                  </TH>
                </TR>
              </THead>
              <TBody>
                {invites.data.map((open) => {
                  const expired = new Date(open.expiresAt).getTime() <= now.getTime();
                  return (
                    <TR key={open.email}>
                      <TD className="font-medium">{open.email}</TD>
                      <TD className="text-muted">{tRole(open.role)}</TD>
                      <TD className={expired ? 'text-bad' : 'text-muted'}>{expired ? t('invites.expired') : day(open.expiresAt)}</TD>
                      <TD className="text-right">
                        {/* An owner invitation is ours to make and to renew, not the console's. */}
                        {open.role !== 'owner' && (
                          <Button variant="ghost" size="sm" disabled={invite.isPending} onClick={() => invite.mutate({ email: open.email, role: open.role, renewal: true })}>
                            {t('invites.renew')}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(open.email)}>
                          {t('invites.revoke')}
                        </Button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </section>
      )}

      {manages && (
        <InviteDialog
          open={inviting}
          busy={invite.isPending}
          problem={invite.isError && !invite.variables?.renewal ? tError(codeOf(invite.error)) : null}
          onClose={() => {
            setInviting(false);
            invite.reset();
          }}
          onSubmit={(email, role) => invite.mutate({ email, role })}
        />
      )}

      <Dialog
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title={leaving?.userId === myId ? t('leaveDialog.title') : t('removeDialog.title', { email: leaving?.email ?? '' })}
        description={leaving?.userId === myId ? t('leaveDialog.body') : t('removeDialog.body')}
        closeLabel={tCommon('close')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setLeaving(null)}>
              {tCommon('cancel')}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => leaving && remove.mutate(leaving)}>
              {leaving?.userId === myId ? t('leaveDialog.confirm') : t('removeDialog.confirm')}
            </Button>
          </>
        }
      />
    </div>
  );
}

function InviteDialog({ open, busy, problem, onClose, onSubmit }: { open: boolean; busy: boolean; problem: string | null; onClose: () => void; onSubmit: (email: string, role: Role) => void }) {
  const t = useTranslations('members.inviteDialog');
  const tRole = useTranslations('roles');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [shape, setShape] = useState(false);

  // Closed, however it was closed: the next invitation starts from an empty form.
  useEffect(() => {
    if (open) return;
    setEmail('');
    setRole('viewer');
    setShape(false);
  }, [open]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = normaliseEmail(email);
    if (!looksLikeEmail(address)) {
      setShape(true);
      return;
    }
    setShape(false);
    onSubmit(address, role);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('title')}
      description={t('description')}
      closeLabel={tCommon('close')}
    >
      <form method="post" onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Field label={t('email')} error={shape ? tError('invalid') : (problem ?? undefined)}>
          <Input type="email" autoComplete="off" autoFocus required value={email} disabled={busy} onChange={(event) => setEmail(event.target.value)} />
        </Field>
        <Field label={t('role')}>
          <Select value={role} disabled={busy} onChange={(event) => setRole(event.target.value as Role)}>
            {INVITABLE_ROLES.map((option) => (
              <option key={option} value={option}>
                {tRole(option)}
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
