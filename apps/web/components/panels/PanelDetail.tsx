'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type FormEvent } from 'react';
import { DbError, createPanelInvite, removePanelMember, revokePanelInvite, type Membership, type PanelDetail as Panel } from '@hakemli/db';
import { ArrowLeftIcon, Badge, Button, CodeBlock, Dialog, EmptyState, Field, Input, SectionTitle, TBody, TD, TH, THead, TR, Table, useToast } from '@hakemli/ui';
import { PageTitle } from '@/components/page/PageTitle';
import { orgPath } from '@/lib/paths';
import { browserSupabase } from '@/lib/supabase/browser';

const codeOf = (error: unknown) => (error instanceof DbError ? error.code : 'unexpected');
const whole = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);

/**
 * One panel (D-046): its people by code, and the codes that let people in. Each code and its join link are stored and
 * shown in the table so editors can copy them again. Editors and up make and revoke codes and take people out.
 */
export function PanelDetail({ org, panel, edits, joinBase }: { org: Membership; panel: Panel; edits: boolean; joinBase: string }) {
  const t = useTranslations('panels');
  const tError = useTranslations('errors');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const toast = useToast();
  const [making, setMaking] = useState(false);
  const [uses, setUses] = useState('');
  const [days, setDays] = useState('30');
  const [made, setMade] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const day = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  async function run(work: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await work();
      if (done) toast.show({ title: done });
      router.refresh();
    } catch (error) {
      toast.show({ title: tError(codeOf(error)), tone: 'bad' });
    } finally {
      setBusy(false);
    }
  }

  async function make(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const invite = await createPanelInvite(browserSupabase(), panel.id, { maxUses: whole(uses), days: whole(days) });
      setMade(invite.code);
    });
  }

  const closeMade = () => {
    setMaking(false);
    setMade(null);
    setUses('');
  };

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-3">
        <Link href={orgPath(org.slug, 'panel')} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeftIcon aria-hidden className="size-4" />
          {t('back')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="flex flex-col gap-2">
            <PageTitle title={panel.name} info={t('info')} />
            <p className="text-sm text-muted">
              {t(`join.${panel.joinMode}`)} · <span className="font-mono">{panel.slug}</span>
            </p>
          </div>
          {edits && (
            <Button variant="primary" onClick={() => setMaking(true)}>
              {t('invite.create')}
            </Button>
          )}
        </div>
      </div>

      <section className="flex flex-col gap-4">
        <SectionTitle>{t('members.title')}</SectionTitle>
        <p className="max-w-[64ch] text-sm text-muted">{t('members.lead')}</p>
        {panel.members.length === 0 ? (
          <EmptyState title={t('members.empty')} body={t('members.emptyBody')} />
        ) : (
          <Table label={t('members.title')}>
            <THead>
              <TR>
                <TH>{t('members.code')}</TH>
                <TH>{t('members.state')}</TH>
                <TH>{t('members.joined')}</TH>
                <TH>
                  <span className="sr-only">{t('members.actions')}</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {panel.members.map((member) => (
                <TR key={member.code} className={member.state === 'removed' ? 'text-muted' : undefined}>
                  <TD className="font-mono">{member.code}</TD>
                  <TD>
                    <Badge tone={member.state === 'active' ? 'good' : member.state === 'requested' ? 'info' : 'neutral'}>{t(`members.states.${member.state}`)}</Badge>
                  </TD>
                  <TD className="text-muted">{day(member.joinedAt)}</TD>
                  <TD className="text-right">
                    {edits && member.state !== 'removed' && (
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRemoving(member.code)}>
                        {t('members.remove')}
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </section>

      <section className="flex flex-col gap-4">
        <SectionTitle>{t('invites.title')}</SectionTitle>
        {panel.invites.length === 0 ? (
          <p className="text-sm text-muted">{t('invites.empty')}</p>
        ) : (
          <Table label={t('invites.title')}>
            <THead>
              <TR>
                <TH>{t('invites.code')}</TH>
                <TH numeric>{t('invites.uses')}</TH>
                <TH>{t('invites.expires')}</TH>
                <TH>
                  <span className="sr-only">{t('members.actions')}</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {panel.invites.map((invite) => {
                const live = invite.revokedAt === null && (invite.expiresAt === null || new Date(invite.expiresAt) > new Date()) && (invite.maxUses === null || invite.uses < invite.maxUses);
                return (
                  <TR key={invite.id} className={live ? undefined : 'text-muted'}>
                    <TD className="font-mono">{invite.code ?? t('invites.prefix', { prefix: invite.prefix })}</TD>
                    <TD numeric>{invite.maxUses === null ? format.number(invite.uses) : t('invites.usesOf', { uses: format.number(invite.uses), max: format.number(invite.maxUses) })}</TD>
                    <TD className="text-muted">{invite.revokedAt ? t('invites.revokedOn', { date: day(invite.revokedAt) }) : invite.expiresAt ? day(invite.expiresAt) : t('invites.never')}</TD>
                    <TD className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {invite.code !== null && live && (
                          <Button variant="ghost" size="sm" onClick={() => { void navigator.clipboard.writeText(`${joinBase}/${invite.code}`).then(() => toast.show({ title: t('invites.linkCopied') })); }}>
                            {t('invites.copyLink')}
                          </Button>
                        )}
                        {edits && invite.revokedAt === null && (
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(() => revokePanelInvite(browserSupabase(), invite.id), t('invites.revoked'))}>
                            {t('invites.revoke')}
                          </Button>
                        )}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </section>

      <Dialog
        open={making}
        onClose={closeMade}
        closeLabel={tCommon('close')}
        title={made ? t('invite.madeTitle') : t('invite.create')}
        description={made ? t('invite.madeLead') : t('invite.lead')}
        footer={
          made ? (
            <Button variant="primary" onClick={closeMade}>
              {t('invite.done')}
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={closeMade}>
                {tCommon('cancel')}
              </Button>
              <Button type="submit" form="invite-create" variant="primary" loading={busy}>
                {t('invite.create')}
              </Button>
            </>
          )
        }
      >
        {made ? (
          <div className="flex flex-col gap-4">
            <CodeBlock code={made} label={t('invite.code')} copyLabel={t('invite.copy')} onCopied={() => toast.show({ title: t('invite.copied') })} />
            <CodeBlock code={`${joinBase}/${made}`} label={t('invite.link')} copyLabel={t('invite.copy')} onCopied={() => toast.show({ title: t('invite.copied') })} />
          </div>
        ) : (
          <form id="invite-create" method="post" onSubmit={make} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('invite.uses')} hint={t('invite.usesHint')}>
              <Input inputMode="numeric" value={uses} onChange={(event) => setUses(event.target.value.replace(/\D/g, '').slice(0, 6))} />
            </Field>
            <Field label={t('invite.days')} hint={t('invite.daysHint')}>
              <Input inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value.replace(/\D/g, '').slice(0, 3))} />
            </Field>
          </form>
        )}
      </Dialog>

      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        closeLabel={tCommon('close')}
        title={t('members.removeTitle', { code: removing ?? '' })}
        description={t('members.removeBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              {tCommon('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const code = removing;
                setRemoving(null);
                if (code) void run(() => removePanelMember(browserSupabase(), panel.id, code), t('members.removed'));
              }}
            >
              {t('members.remove')}
            </Button>
          </>
        }
      />
    </div>
  );
}
