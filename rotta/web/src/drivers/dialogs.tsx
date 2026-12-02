import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useCreateDriver, useDriverAccount } from '@/api/queries';
import type { TempAccount } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { QrCanvas } from '@/ui/QrCanvas';

const LOCALES = [
  ['it', 'Italiano'],
  ['bg', 'Български'],
  ['en', 'English'],
  ['ro', 'Română'],
  ['es-419', 'Español (LatAm)'],
] as const;

const ERRORS: Record<string, MessageKey> = {
  EMAIL_TAKEN: 'drivers.err.EMAIL_TAKEN',
  HAS_ACCOUNT: 'drivers.err.HAS_ACCOUNT',
  ACCOUNT_SHARED: 'drivers.err.ACCOUNT_SHARED',
  NO_ACCOUNT: 'drivers.err.NO_ACCOUNT',
};
export const accountError = (e: unknown): MessageKey =>
  e instanceof ApiError
    ? (ERRORS[e.code] ?? (e.status === 403 ? 'error.forbidden' : 'error.generic'))
    : 'error.generic';

/** Нов шофьор; с имейл — и акаунт с временна парола (SPEC инв. 39). */
export function NewDriverDialog({
  open,
  onClose,
  onAccount,
}: {
  open: boolean;
  onClose: () => void;
  onAccount: (a: TempAccount) => void;
}) {
  const { t } = useI18n();
  const create = useCreateDriver();
  const [f, setF] = useState({ firstName: '', lastName: '', phone: '', locale: 'it', email: '' });
  const [error, setError] = useState<MessageKey | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await create.mutateAsync({
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        phone: f.phone.trim() || null,
        locale: f.locale,
        ...(f.email.trim() ? { email: f.email.trim() } : {}),
      });
      setF({ firstName: '', lastName: '', phone: '', locale: 'it', email: '' });
      create.reset();
      onClose();
      if (r.account) onAccount(r.account);
    } catch (err) {
      setError(accountError(err));
    }
  }
  return (
    <Dialog open={open} title={t('drivers.new')} onClose={onClose} closeLabel={t('common.close')}>
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label={t('drivers.firstName')}
          required
          value={f.firstName}
          onChange={(e) => set('firstName', e.target.value)}
        />
        <TextField
          label={t('drivers.lastName')}
          required
          value={f.lastName}
          onChange={(e) => set('lastName', e.target.value)}
        />
        <TextField
          label={t('drivers.phone')}
          type="tel"
          value={f.phone}
          onChange={(e) => set('phone', e.target.value)}
        />
        <SelectField
          label={t('drivers.locale')}
          value={f.locale}
          onChange={(e) => set('locale', e.target.value)}
        >
          {LOCALES.map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </SelectField>
        <TextField
          label={`${t('drivers.email')} (${t('common.optional')})`}
          type="email"
          className="sm:col-span-2"
          hint={t('drivers.emailHint')}
          value={f.email}
          onChange={(e) => set('email', e.target.value)}
        />
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Вход за съществуващ шофьор, който досега е бил само с QR. */
export function AccountDialog({
  driver,
  onClose,
  onAccount,
}: {
  driver: { id: string; name: string } | null;
  onClose: () => void;
  onAccount: (a: TempAccount) => void;
}) {
  const { t } = useI18n();
  const add = useDriverAccount();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!driver) return;
    setError(null);
    try {
      const r = await add.mutateAsync({ id: driver.id, email: email.trim() });
      setEmail('');
      add.reset();
      onClose();
      onAccount(r.account);
    } catch (err) {
      setError(accountError(err));
    }
  }
  return (
    <Dialog
      open={driver !== null}
      title={`${t('drivers.createAccount')} — ${driver?.name ?? ''}`}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label={t('drivers.email')}
          type="email"
          required
          hint={t('drivers.emailHint')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {error && <Notice tone="error">{t(error)}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={add.isPending}>
            {t('drivers.createAccount')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Временната парола — показва се веднъж, никога по имейл (SPEC инв. 39). Затварянето я забравя. */
export function TempPasswordDialog({
  account,
  onClose,
}: {
  account: TempAccount | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const close = () => {
    setCopied(false);
    onClose();
  };
  return (
    <Dialog
      open={account !== null}
      title={t('drivers.tempTitle')}
      onClose={close}
      closeLabel={t('common.close')}
    >
      {account && (
        <div className="flex flex-col gap-4">
          <p className="text-ink-2">{t('drivers.tempLead')}</p>
          <p className="text-[14px] text-ink-2">{account.email}</p>
          <div className="flex items-center gap-3 rounded-2xl bg-road p-4">
            <code
              className="num flex-1 text-[24px] font-bold tracking-wider select-all"
              data-testid="temp-password"
            >
              {account.tempPassword}
            </code>
            <Button
              small
              icon="ContentCopy"
              onClick={() =>
                void navigator.clipboard
                  ?.writeText(account.tempPassword)
                  .then(() => setCopied(true))
              }
            >
              {copied ? t('common.copied') : t('common.copy')}
            </Button>
          </div>
          <div className="flex justify-end">
            <Button variant="primary" onClick={close}>
              {t('common.done')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** QR за активиране на телефона: `rotta1:<id>.<secret>`, 15 мин, веднъж (SPEC инв. 8). */
export function QrDialog({
  code,
  name,
  onClose,
}: {
  code: string | null;
  name: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={code !== null}
      title={t('drivers.qrTitle', { name })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      {code && (
        <div className="flex flex-col items-center gap-4 text-center">
          <p className="text-ink-2">{t('drivers.qrLead')}</p>
          <div className="rounded-3xl bg-white p-3">
            <QrCanvas text={`rotta1:${code}`} label={t('drivers.qrTitle', { name })} size={260} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
