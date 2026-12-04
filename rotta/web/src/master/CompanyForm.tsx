import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useCreateCompany, type Invite } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { InviteResult } from './InviteResult';

/** The server's rules (`master-companies.ts`), checked here so the field says what is wrong. */
const VAT = /^[A-Z]{2}[0-9A-Z]{2,13}$/;
const vatOf = (v: string) => v.replace(/[\s.-]/g, '').toUpperCase();
const ERRORS: Record<string, MessageKey> = {
  DRIVER_ACCOUNT: 'master.co.err.DRIVER_ACCOUNT',
  VAT_EXISTS: 'master.co.err.VAT_EXISTS',
};

/** Нова фирма: собственикът получава покана, пробата тече от нея (SPEC инв. 65). */
export function CompanyForm() {
  const { t } = useI18n();
  const create = useCreateCompany();
  const [f, setF] = useState({
    name: '',
    vatNumber: '',
    ownerName: '',
    ownerEmail: '',
    trialDays: '30',
  });
  const [error, setError] = useState<MessageKey | null>(null);
  const [tried, setTried] = useState(false);
  const vat = vatOf(f.vatNumber);
  const bad = {
    name: f.name.trim().length < 2,
    vat: vat !== '' && !VAT.test(vat),
    ownerName: f.ownerName.trim().length < 2,
    ownerEmail: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.ownerEmail.trim()),
    trial: !/^\d{1,2}$/.test(f.trialDays) || Number(f.trialDays) > 90,
  };
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (Object.values(bad).some(Boolean)) return;
    try {
      const r = await create.mutateAsync({
        name: f.name.trim(),
        ...(vat ? { vatNumber: vat } : {}),
        ownerName: f.ownerName.trim(),
        ownerEmail: f.ownerEmail.trim(),
        trialDays: Number(f.trialDays),
      });
      setInvite(r.invite);
      setF({ name: '', vatNumber: '', ownerName: '', ownerEmail: '', trialDays: '30' });
      setTried(false);
    } catch (err) {
      setError((err instanceof ApiError ? ERRORS[err.code] : undefined) ?? errorKey(err));
    }
  }
  return (
    <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <TextField
        label={t('master.co.name')}
        required
        minLength={2}
        maxLength={120}
        error={tried && bad.name ? t('master.err.name') : null}
        value={f.name}
        onChange={(e) => set('name', e.target.value)}
      />
      <TextField
        label={t('master.co.vat')}
        hint={t('master.co.vatHint')}
        maxLength={20}
        autoComplete="off"
        className="num"
        error={tried && bad.vat ? t('master.err.vat') : null}
        value={f.vatNumber}
        onChange={(e) => set('vatNumber', e.target.value)}
      />
      <TextField
        label={t('master.co.ownerName')}
        required
        minLength={2}
        maxLength={120}
        autoComplete="off"
        error={tried && bad.ownerName ? t('master.err.name') : null}
        value={f.ownerName}
        onChange={(e) => set('ownerName', e.target.value)}
      />
      <TextField
        label={t('master.co.ownerEmail')}
        type="email"
        required
        maxLength={254}
        autoComplete="off"
        error={tried && bad.ownerEmail ? t('company.err.email') : null}
        value={f.ownerEmail}
        onChange={(e) => set('ownerEmail', e.target.value)}
      />
      <TextField
        label={t('master.co.trialDays')}
        inputMode="numeric"
        className="num"
        hint={t('master.co.trialHint')}
        error={tried && bad.trial ? t('master.err.trial') : null}
        value={f.trialDays}
        onChange={(e) => set('trialDays', e.target.value.replace(/\D/g, '').slice(0, 2))}
      />
      <div className="flex items-end">
        <Button type="submit" variant="primary" icon="Add" disabled={create.isPending}>
          {t('master.co.create')}
        </Button>
      </div>
      {error && (
        <div className="md:col-span-2">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
      {invite !== undefined && (
        <div className="md:col-span-2">
          <InviteResult invite={invite} />
        </div>
      )}
    </form>
  );
}
