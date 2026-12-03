import { useMemo, useState, type FormEvent } from 'react';
import { useCustomers, useSaveCustomer } from '@/api/queries';
import type { Customer } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { PortalLink } from '@/customers/PortalLink';
import { TextField } from '@/ui/Field';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { ImportRegistry } from '@/import/ImportRegistry';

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
const blank: Form = {
  name: '',
  vatNumber: '',
  email: '',
  phone: '',
  address: '',
  podEmail: true,
  taxCode: '',
  sdiCode: '',
  pec: '',
  postalCode: '',
  city: '',
  province: '',
  country: 'IT',
};
type TextKey = Exclude<keyof Form, 'podEmail'>;
const INVOICING: { key: TextKey; label: MessageKey; span?: string; max: number }[] = [
  { key: 'postalCode', label: 'customers.postalCode', max: 16 },
  { key: 'city', label: 'customers.city', max: 120 },
  { key: 'province', label: 'customers.province', max: 2 },
  { key: 'country', label: 'customers.country', max: 2 },
  { key: 'taxCode', label: 'customers.taxCode', max: 16 },
  { key: 'sdiCode', label: 'customers.sdiCode', max: 7 },
  { key: 'pec', label: 'customers.pec', span: 'sm:col-span-2', max: 254 },
];
const orNull = (v: string) => (v.trim() ? v.trim() : null);

/** Клиентите: адрес и телефон за спирките; имейлът не отива на телефона на шофьора (SPEC инв. 38). */
export function Customers() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const customers = useCustomers();
  const save = useSaveCustomer();
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [f, setF] = useState<Form>(blank);
  const [error, setError] = useState(false);
  const [portal, setPortal] = useState<{ id: string; name: string } | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (customers.data ?? []).filter(
      (c) => !q || `${c.name} ${c.address ?? ''} ${c.vatNumber ?? ''}`.toLowerCase().includes(q),
    );
  }, [customers.data, query]);

  const open = (c?: Customer) => {
    setEditing(c ? { id: c.id } : {});
    setF(
      c
        ? {
            name: c.name,
            vatNumber: c.vatNumber ?? '',
            email: c.email ?? '',
            phone: c.phone ?? '',
            address: c.address ?? '',
            podEmail: c.podEmail,
            taxCode: c.taxCode ?? '',
            sdiCode: c.sdiCode ?? '',
            pec: c.pec ?? '',
            postalCode: c.postalCode ?? '',
            city: c.city ?? '',
            province: c.province ?? '',
            country: c.country ?? 'IT',
          }
        : blank,
    );
    setError(false);
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await save.mutateAsync({
        ...(editing?.id ? { id: editing.id } : {}),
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
        country: f.country.trim().toUpperCase() || 'IT',
      });
      setEditing(null);
    } catch {
      setError(true);
    }
  }
  const set = (k: TextKey, v: string) => setF((x) => ({ ...x, [k]: v }));

  return (
    <>
      <PageHeader title={t('customers.title')}>
        <input
          type="search"
          aria-label={t('customers.search')}
          placeholder={t('customers.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-10 w-64 rounded-full border border-line-strong bg-panel px-4"
        />
        {editable && (
          <Button icon="Upload" onClick={() => setImporting(true)}>
            {t('reg.action')}
          </Button>
        )}
        {editable && (
          <Button variant="primary" icon="Add" onClick={() => open()}>
            {t('customers.new')}
          </Button>
        )}
      </PageHeader>
      {importing && <ImportRegistry kind="customers" onClose={() => setImporting(false)} />}
      {customers.data && customers.data.length === 0 && (
        <Panel>
          <Empty icon="Storefront" text={t('customers.empty')} />
        </Panel>
      )}
      {shown.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {shown.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
                <div className="min-w-[240px] flex-1">
                  <div className="font-bold">{c.name}</div>
                  <div className="text-[13px] text-ink-2">{c.address ?? ''}</div>
                </div>
                <div className="num w-44 text-[13px] text-ink-2">{c.phone ?? ''}</div>
                <div className="num w-36 text-[13px] text-ink-3">{c.vatNumber ?? ''}</div>
                {editable && (
                  <Button
                    small
                    variant="ghost"
                    icon="Link"
                    onClick={() => setPortal({ id: c.id, name: c.name })}
                  >
                    {t('portal.action')}
                  </Button>
                )}
                {editable && (
                  <Button small variant="ghost" icon="Edit" onClick={() => open(c)}>
                    {t('common.edit')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {portal && <PortalLink customer={portal} onClose={() => setPortal(null)} />}
      <Dialog
        open={editing !== null}
        title={editing?.id ? t('common.edit') : t('customers.new')}
        onClose={() => setEditing(null)}
        closeLabel={t('common.close')}
      >
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label={t('customers.name')}
            required
            className="sm:col-span-2"
            value={f.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <TextField
            label={t('customers.vat')}
            value={f.vatNumber}
            onChange={(e) => set('vatNumber', e.target.value)}
          />
          <TextField
            label={t('customers.phone')}
            type="tel"
            value={f.phone}
            onChange={(e) => set('phone', e.target.value)}
          />
          <TextField
            label={t('customers.email')}
            type="email"
            className="sm:col-span-2"
            value={f.email}
            onChange={(e) => set('email', e.target.value)}
          />
          <TextField
            label={t('customers.address')}
            className="sm:col-span-2"
            value={f.address}
            onChange={(e) => set('address', e.target.value)}
          />
          <fieldset className="grid grid-cols-1 gap-4 sm:col-span-2 sm:grid-cols-2">
            <legend className="mb-1 text-[14px] font-bold">{t('customers.invoicing')}</legend>
            {INVOICING.map((x) => (
              <TextField
                key={x.key}
                label={t(x.label)}
                className={x.span ?? ''}
                maxLength={x.max}
                type={x.key === 'pec' ? 'email' : 'text'}
                value={f[x.key]}
                onChange={(e) => set(x.key, e.target.value)}
              />
            ))}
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
              <Notice tone="error">{t('error.validation')}</Notice>
            </div>
          )}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={save.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
