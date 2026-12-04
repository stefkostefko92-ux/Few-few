import { useState, type FormEvent } from 'react';
import { errorKey, invalidFields } from '@/api/errors';
import { useSaveCustomer } from '@/api/queries';
import type { Customer } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { isVatNumber } from '@/lib/italy';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

type Form = {
  name: string;
  vatNumber: string;
  email: string;
  phone: string;
  address: string;
  podEmail: boolean;
  taxCode: string;
  sdiCode: string;
  pec: string;
  postalCode: string;
  city: string;
  province: string;
  country: string;
};
type TextKey = Exclude<keyof Form, 'podEmail'>;

const formOf = (c?: Customer): Form => ({
  name: c?.name ?? '',
  vatNumber: c?.vatNumber ?? '',
  email: c?.email ?? '',
  phone: c?.phone ?? '',
  address: c?.address ?? '',
  podEmail: c?.podEmail ?? true,
  taxCode: c?.taxCode ?? '',
  sdiCode: c?.sdiCode ?? '',
  pec: c?.pec ?? '',
  postalCode: c?.postalCode ?? '',
  city: c?.city ?? '',
  province: c?.province ?? '',
  country: c?.country ?? 'IT',
});

/** The server's bounds (`domain/registry-schemas.ts`), so nothing typed is cut off there. */
const MAIN: { key: TextKey; label: MessageKey; span?: string; max: number; type?: string }[] = [
  { key: 'vatNumber', label: 'customers.vat', max: 32 },
  { key: 'phone', label: 'customers.phone', max: 32, type: 'tel' },
  { key: 'email', label: 'customers.email', span: 'sm:col-span-2', max: 254, type: 'email' },
  { key: 'address', label: 'customers.address', span: 'sm:col-span-2', max: 300 },
];
const INVOICING: { key: TextKey; label: MessageKey; span?: string; max: number; type?: string }[] =
  [
    { key: 'postalCode', label: 'customers.postalCode', max: 16 },
    { key: 'city', label: 'customers.city', max: 120 },
    { key: 'province', label: 'customers.province', max: 2 },
    { key: 'country', label: 'customers.country', max: 2 },
    { key: 'taxCode', label: 'customers.taxCode', max: 16 },
    { key: 'sdiCode', label: 'customers.sdiCode', max: 7 },
    { key: 'pec', label: 'customers.pec', span: 'sm:col-span-2', max: 254, type: 'email' },
  ];
/** What to say under a field the server refused. */
const FIX: Partial<Record<TextKey, MessageKey>> = {
  vatNumber: 'customers.err.vatNumber',
  taxCode: 'company.err.taxCode',
  sdiCode: 'customers.err.sdiCode',
  email: 'company.err.email',
  pec: 'company.err.email',
  country: 'company.err.country',
  postalCode: 'customers.err.postalCode',
};
const orNull = (v: string) => (v.trim() ? v.trim() : null);

/** Нов клиент или промяна: грешното поле казва какво не е наред, останалото остава написано. */
export function CustomerDialog({
  customer,
  onClose,
}: {
  customer?: Customer;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const save = useSaveCustomer();
  const [f, setF] = useState<Form>(() => formOf(customer));
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<MessageKey | null>(null);
  const set = (k: TextKey, v: string) => {
    setF((x) => ({ ...x, [k]: v }));
    if (invalid.has(k)) setInvalid(new Set([...invalid].filter((x) => x !== k)));
  };
  const country = f.country.trim().toUpperCase() || 'IT';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Caught here, not at issue time: FatturaPA needs a 5-digit CAP for Italy (`invoicing/fatturapa.ts`).
    const wrong = new Set<string>();
    if (f.vatNumber.trim() && !isVatNumber(f.vatNumber, country)) wrong.add('vatNumber');
    if (country === 'IT' && f.postalCode.trim() && !/^\d{5}$/.test(f.postalCode.trim()))
      wrong.add('postalCode');
    if (wrong.size) {
      setInvalid(wrong);
      setError('error.validation');
      return;
    }
    try {
      await save.mutateAsync({
        ...(customer ? { id: customer.id } : {}),
        name: f.name.trim(),
        vatNumber: orNull(f.vatNumber),
        email: orNull(f.email),
        phone: orNull(f.phone),
        address: orNull(f.address),
        podEmail: f.podEmail,
        taxCode: orNull(f.taxCode)?.toUpperCase() ?? null,
        sdiCode: orNull(f.sdiCode)?.toUpperCase() ?? null,
        pec: orNull(f.pec),
        postalCode: orNull(f.postalCode),
        city: orNull(f.city),
        province: orNull(f.province)?.toUpperCase() ?? null,
        country,
      });
      onClose();
    } catch (err) {
      setInvalid(invalidFields(err));
      setError(errorKey(err));
    }
  }

  const field = (x: (typeof MAIN)[number]) => (
    <TextField
      key={x.key}
      label={t(x.label)}
      className={x.span ?? ''}
      maxLength={x.max}
      type={x.type ?? 'text'}
      value={f[x.key]}
      error={invalid.has(x.key) ? t(FIX[x.key] ?? 'company.err.other') : null}
      onChange={(e) => set(x.key, e.target.value)}
    />
  );

  return (
    <Dialog
      open
      title={customer ? t('common.edit') : t('customers.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label={t('customers.name')}
          required
          maxLength={200}
          className="sm:col-span-2"
          value={f.name}
          error={invalid.has('name') ? t('company.err.other') : null}
          onChange={(e) => set('name', e.target.value)}
        />
        {MAIN.map(field)}
        <fieldset className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2">
          <legend className="mb-1 text-[14px] font-bold">{t('customers.invoicing')}</legend>
          {INVOICING.map(field)}
          <p className="text-[13px] text-ink-3 sm:col-span-2">{t('customers.sdiHint')}</p>
        </fieldset>
        <label className="flex items-start gap-3 sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 accent-[var(--sky-ink)]"
            checked={f.podEmail}
            onChange={(e) => setF((x) => ({ ...x, podEmail: e.target.checked }))}
          />
          <span>
            <span className="font-semibold">{t('customers.podEmail')}</span>
            <span className="block text-[13px] text-ink-2">{t('customers.podEmailLead')}</span>
          </span>
        </label>
        {error && (
          <div className="sm:col-span-2">
            <Notice tone="error">{t(error)}</Notice>
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={save.isPending || !f.name.trim()}>
            {t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
