import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useUpdateDriver } from '@/api/drivers';
import { errorKey } from '@/api/errors';
import { useCreateDriver, useDriverAccount } from '@/api/queries';
import type { Driver, TempAccount } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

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
  DRIVER_LIMIT: 'drivers.err.DRIVER_LIMIT',
};
export const accountError = (e: unknown): MessageKey =>
  (e instanceof ApiError ? ERRORS[e.code] : undefined) ?? errorKey(e);

/** The language's own name; the raw code (`es-419`) only for one we do not know. */
export const localeName = (code: string): string => LOCALES.find(([v]) => v === code)?.[1] ?? code;

const formOf = (d?: Driver) => ({
  firstName: d?.firstName ?? '',
  lastName: d?.lastName ?? '',
  phone: d?.phone ?? '',
  locale: d?.locale ?? 'it',
  email: '',
});

/**
 * Нов шофьор (с имейл — и акаунт с временна парола, SPEC инв. 39) или промяна на профила му. Границите на
 * полетата са тези на сървъра (`DriverBody`), затова написаното не се отрязва там.
 */
export function DriverDialog({
  driver,
  onClose,
  onAccount,
}: {
  driver?: Driver;
  onClose: () => void;
  onAccount: (a: TempAccount) => void;
}) {
  const { t } = useI18n();
  const create = useCreateDriver();
  const update = useUpdateDriver();
  const [f, setF] = useState(() => formOf(driver));
  const [error, setError] = useState<MessageKey | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const busy = create.isPending || update.isPending;
  const blank = !f.firstName.trim() || !f.lastName.trim();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (blank) return;
    setError(null);
    const body = {
      firstName: f.firstName.trim(),
      lastName: f.lastName.trim(),
      phone: f.phone.trim() || null,
      locale: f.locale,
    };
    try {
      if (driver) {
        await update.mutateAsync({ id: driver.id, ...body });
        onClose();
        return;
      }
      const r = await create.mutateAsync({
        ...body,
        ...(f.email.trim() ? { email: f.email.trim() } : {}),
      });
      onClose();
      if (r.account) onAccount(r.account);
    } catch (err) {
      setError(accountError(err));
    }
  }
  return (
    <Dialog
      open
      title={driver ? t('drivers.edit') : t('drivers.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label={t('drivers.firstName')}
          required
          maxLength={80}
          autoComplete="off"
          value={f.firstName}
          onChange={(e) => set('firstName', e.target.value)}
        />
        <TextField
          label={t('drivers.lastName')}
          required
          maxLength={80}
          autoComplete="off"
          value={f.lastName}
          onChange={(e) => set('lastName', e.target.value)}
        />
        <TextField
          label={t('drivers.phone')}
          type="tel"
          maxLength={32}
          autoComplete="off"
          value={f.phone}
          onChange={(e) => set('phone', e.target.value)}
        />
        <SelectField
          label={t('drivers.locale')}
          value={f.locale}
          onChange={(e) => set('locale', e.target.value)}
        >
          {LOCALES.map(([v, label]) => (
            <option key={v} value={v} lang={v}>
              {label}
            </option>
          ))}
        </SelectField>
        {!driver && (
          <TextField
            label={`${t('drivers.email')} (${t('common.optional')})`}
            type="email"
            maxLength={254}
            autoComplete="off"
            className="sm:col-span-2"
            hint={t('drivers.emailHint')}
            value={f.email}
            onChange={(e) => set('email', e.target.value)}
          />
        )}
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || blank}>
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
          maxLength={254}
          autoComplete="off"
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
