import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useCompanies,
  useExtendCompany,
  useResendInvite,
  type CompanyRow,
  type Invite,
  type Reauth,
} from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';
import { CompanyForm } from './CompanyForm';
import { ContractDialog } from './ContractDialog';
import { InviteResult } from './InviteResult';
import { ReauthDialog } from './Reauth';

/** Фирмите от мастър панела (SPEC инв. 65): абонамент, покана, удължаване. */

const TONE = { unlimited: 'muted', trial: 'sky', active: 'ok', expired: 'danger' } as const;

function ExtendDialog({ company, onClose }: { company: CompanyRow; onClose: () => void }) {
  const { t } = useI18n();
  const extend = useExtendCompany();
  const [days, setDays] = useState('30');
  const [forever, setForever] = useState(false);
  const [max, setMax] = useState(company.maxDrivers ? String(company.maxDrivers) : '');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function next(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setAsking(true);
  }
  async function confirm(r: Reauth) {
    try {
      await extend.mutateAsync({
        id: company.id,
        days: forever ? null : Number(days),
        maxDrivers: max ? Number(max) : null,
        reason: reason.trim(),
        ...r,
      });
      onClose();
    } catch (err) {
      setError(
        t(
          err instanceof ApiError && err.code === 'REAUTH_FAILED'
            ? 'master.err.REAUTH_FAILED'
            : 'error.validation',
        ),
      );
    }
  }
  return (
    <>
      <Dialog
        open={!asking}
        title={t('master.co.extendTitle', { name: company.name })}
        onClose={onClose}
        closeLabel={t('common.close')}
      >
        <form onSubmit={next} className="flex flex-col gap-4">
          <label className="flex items-center gap-2 text-[14px]">
            <input
              type="checkbox"
              checked={forever}
              onChange={(e) => setForever(e.target.checked)}
            />
            {t('master.co.forever')}
          </label>
          {!forever && (
            <TextField
              label={t('master.co.days')}
              inputMode="numeric"
              required
              className="num"
              value={days}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          )}
          <TextField
            label={t('master.co.maxDrivers')}
            inputMode="numeric"
            className="num"
            hint={t('master.co.maxDriversHint')}
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/\D/g, '').slice(0, 5))}
          />
          <TextField
            label={t('master.co.reason')}
            required
            minLength={3}
            placeholder={t('master.co.reasonHint')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button type="submit" variant="primary" icon="Check">
            {t('master.co.extend')}
          </Button>
        </form>
      </Dialog>
      <ReauthDialog
        open={asking}
        busy={extend.isPending}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

export function Companies() {
  const { t, tag } = useI18n();
  const list = useCompanies();
  const resend = useResendInvite();
  const [extending, setExtending] = useState<CompanyRow | null>(null);
  const [contract, setContract] = useState<{ company: CompanyRow | null } | null>(null);
  const [invite, setInvite] = useState<{ id: string; invite: Invite } | null>(null);
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(tag) : '—');
  return (
    <div className="flex flex-col gap-6">
      <Panel className="p-6">
        <h2 className="mb-1 text-lg font-bold">{t('master.co.new')}</h2>
        <p className="mb-4 text-[13px] text-ink-3">{t('master.co.what')}</p>
        <CompanyForm />
        <div className="mt-4 border-t border-line pt-4">
          <Button icon="Description" onClick={() => setContract({ company: null })}>
            {t('contract.blank')}
          </Button>
        </div>
      </Panel>
      <Panel className="overflow-x-auto p-6">
        <table className="w-full min-w-[760px] text-[14px]">
          <thead className="text-left text-[12px] text-ink-3">
            <tr>
              <th className="py-1 font-semibold">{t('master.co.name')}</th>
              <th className="py-1 font-semibold">{t('master.co.owner')}</th>
              <th className="py-1 font-semibold">{t('master.co.state')}</th>
              <th className="py-1 text-right font-semibold">{t('master.co.drivers')}</th>
              <th className="py-1" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(list.data ?? []).map((c) => (
              <tr key={c.id} className="align-top">
                <td className="py-2">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-[12px] text-ink-3">{c.vatNumber ?? '—'}</p>
                </td>
                <td className="py-2">
                  <p>{c.owner?.name ?? '—'}</p>
                  <p className="text-[12px] text-ink-3">
                    {c.pendingInvite
                      ? t('master.co.invitePending', { at: day(c.pendingInvite.expiresAt) })
                      : c.owner?.email}
                  </p>
                </td>
                <td className="py-2">
                  <Chip tone={TONE[c.subscription.kind]}>
                    {t(`master.co.kind.${c.subscription.kind}` as MessageKey)}
                  </Chip>
                  {c.subscription.until && (
                    <p className="mt-1 text-[12px] text-ink-3">
                      {t('master.co.until', { at: day(c.subscription.until) })}
                    </p>
                  )}
                </td>
                <td className="num py-2 text-right">
                  {c.drivers}
                  {c.maxDrivers !== null && <span className="text-ink-3"> / {c.maxDrivers}</span>}
                </td>
                <td className="py-2 text-right">
                  <div className="flex justify-end gap-2">
                    <Button
                      small
                      icon="Mail"
                      disabled={resend.isPending}
                      onClick={() =>
                        void resend
                          .mutateAsync(c.id)
                          .then((i) => setInvite({ id: c.id, invite: i }))
                      }
                    >
                      {t('master.co.resend')}
                    </Button>
                    <Button small icon="CalendarMonth" onClick={() => setExtending(c)}>
                      {t('master.co.extend')}
                    </Button>
                    <Button small icon="Description" onClick={() => setContract({ company: c })}>
                      {t('contract.button')}
                    </Button>
                  </div>
                  {invite?.id === c.id && (
                    <div className="mt-2 text-left">
                      <InviteResult invite={invite.invite} />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.isError && <Notice tone="error">{t('error.validation')}</Notice>}
      </Panel>
      {extending && <ExtendDialog company={extending} onClose={() => setExtending(null)} />}
      {contract && <ContractDialog company={contract.company} onClose={() => setContract(null)} />}
    </div>
  );
}
