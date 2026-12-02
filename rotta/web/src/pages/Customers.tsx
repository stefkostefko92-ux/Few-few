import { useMemo, useState, type FormEvent } from 'react';
import { useCustomers, useSaveCustomer } from '@/api/queries';
import type { Customer } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';

type Form = {
  name: string;
  vatNumber: string;
  email: string;
  phone: string;
  address: string;
  podEmail: boolean;
};
const blank: Form = { name: '', vatNumber: '', email: '', phone: '', address: '', podEmail: true };
const orNull = (v: string) => (v.trim() ? v.trim() : null);

/** Клиентите: адрес и телефон за спирките; имейлът не отива на телефона на шофьора (SPEC инв. 38). */
export function Customers() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'DISPATCHER');
  const customers = useCustomers();
  const save = useSaveCustomer();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [f, setF] = useState<Form>(blank);
  const [error, setError] = useState(false);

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
      });
      setEditing(null);
    } catch {
      setError(true);
    }
  }
  const set = (k: keyof Form, v: string) => setF((x) => ({ ...x, [k]: v }));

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
          <Button variant="primary" icon="Add" onClick={() => open()}>
            {t('customers.new')}
          </Button>
        )}
      </PageHeader>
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
                  <Button small variant="ghost" icon="Edit" onClick={() => open(c)}>
                    {t('common.edit')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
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
