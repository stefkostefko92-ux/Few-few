import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useCreateCompany, type Invite } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { InviteResult } from './InviteResult';

const ERRORS: Record<string, 'master.co.err.DRIVER_ACCOUNT' | 'master.co.err.VAT_EXISTS'> = {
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
  const [error, setError] = useState<string | null>(null);
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const r = await create.mutateAsync({
        name: f.name.trim(),
        ...(f.vatNumber.trim() ? { vatNumber: f.vatNumber.trim() } : {}),
        ownerName: f.ownerName.trim(),
        ownerEmail: f.ownerEmail.trim(),
        trialDays: Number(f.trialDays || '30'),
      });
      setInvite(r.invite);
      setF({ name: '', vatNumber: '', ownerName: '', ownerEmail: '', trialDays: '30' });
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      setError(t(key ?? 'error.validation'));
    }
  }
  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <TextField
        label={t('master.co.name')}
        required
        value={f.name}
        onChange={(e) => set('name', e.target.value)}
      />
      <TextField
        label={t('master.co.vat')}
        placeholder="IT01234567890"
        value={f.vatNumber}
        onChange={(e) => set('vatNumber', e.target.value)}
      />
      <TextField
        label={t('master.co.ownerName')}
        required
        value={f.ownerName}
        onChange={(e) => set('ownerName', e.target.value)}
      />
      <TextField
        label={t('master.co.ownerEmail')}
        type="email"
        required
        value={f.ownerEmail}
        onChange={(e) => set('ownerEmail', e.target.value)}
      />
      <TextField
        label={t('master.co.trialDays')}
        inputMode="numeric"
        className="num"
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
          <Notice tone="error">{error}</Notice>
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
