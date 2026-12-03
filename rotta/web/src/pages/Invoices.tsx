import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCustomers } from '@/api/queries';
import { useBillableTrips, useCreateInvoice, useInvoices, type Invoice } from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';

/** Фактурите по година (SPEC инв. 71); нова — от курсовете на един възложител. */
export function invoiceState(i: Invoice): 'DRAFT' | 'ISSUED' | 'SENT' | 'PAID' {
  if (i.status === 'DRAFT') return 'DRAFT';
  if (i.paidAt) return 'PAID';
  return i.sentAt ? 'SENT' : 'ISSUED';
}
const TONE = { DRAFT: 'muted', ISSUED: 'live', SENT: 'sky', PAID: 'ok' } as const;

function NewInvoice({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, tag } = useI18n();
  const navigate = useNavigate();
  const customers = useCustomers();
  const [customerId, setCustomer] = useState<string | null>(null);
  const trips = useBillableTrips(customerId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const create = useCreateInvoice();
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function submit() {
    if (!customerId || !picked.size) return;
    const inv = await create.mutateAsync({ customerId, tripIds: [...picked] });
    onClose();
    void navigate(`/fatture/${inv.id}`);
  }

  return (
    <Dialog
      open={open}
      title={t('invoices.new')}
      onClose={onClose}
      closeLabel={t('common.close')}
      wide
    >
      <div className="flex flex-col gap-4">
        <SelectField
          label={t('invoices.pickCustomer')}
          value={customerId ?? ''}
          onChange={(e) => (setCustomer(e.target.value || null), setPicked(new Set()))}
        >
          <option value="">—</option>
          {(customers.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        {customerId && trips.data && (
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">
              {t('invoices.billable')}
            </legend>
            {trips.data.length === 0 ? (
              <p className="text-ink-3">{t('invoices.noBillable')}</p>
            ) : (
              <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {trips.data.map((tr) => (
                  <li key={tr.id}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-[var(--sky-ink)]"
                        checked={picked.has(tr.id)}
                        onChange={() => toggle(tr.id)}
                      />
                      <span className="num w-24">
                        {new Date(tr.date).toLocaleDateString(tag, { timeZone: 'UTC' })}
                      </span>
                      <span className="flex-1 truncate">{tr.reference ?? '—'}</span>
                      <span className="num font-semibold">{money(tr.priceCents ?? 0, tag)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        )}
        {create.isError && <Notice tone="error">{t('error.generic')}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            icon="Add"
            disabled={!picked.size || create.isPending}
            onClick={() => void submit()}
          >
            {t('invoices.createDraft')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function Invoices() {
  const { t, tag } = useI18n();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const list = useInvoices(year);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const rows = (list.data ?? []).filter((i) =>
    matches(
      query,
      i.number,
      i.customer.name,
      t(`invoices.status.${invoiceState(i)}`),
      new Date(i.issueDate).toLocaleDateString(tag, { timeZone: 'UTC' }),
    ),
  );

  return (
    <>
      <PageHeader title={t('invoices.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <SelectField
          label={t('invoices.year')}
          value={String(year)}
          onChange={(e) => setYear(Number(e.target.value))}
        >
          {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </SelectField>
        <Button variant="primary" icon="Add" onClick={() => setCreating(true)}>
          {t('invoices.new')}
        </Button>
      </PageHeader>
      <Panel>
        {list.data && list.data.length === 0 && (
          <Empty icon="Description" text={t('invoices.empty')} />
        )}
        {list.data && list.data.length > 0 && rows.length === 0 && (
          <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
        )}
        {rows.length > 0 && (
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[13px] text-ink-3">
                <th className="px-5 py-3 font-semibold">{t('invoices.col.number')}</th>
                <th className="px-3 py-3 font-semibold">{t('invoices.col.date')}</th>
                <th className="px-3 py-3 font-semibold">{t('invoices.col.customer')}</th>
                <th className="px-3 py-3 text-right font-semibold">{t('invoices.col.total')}</th>
                <th className="px-5 py-3 font-semibold">{t('invoices.col.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((i) => {
                const st = invoiceState(i);
                return (
                  <tr key={i.id}>
                    <td className="num px-5 py-3 font-semibold">
                      <Link to={`/fatture/${i.id}`} className="text-sky-ink hover:underline">
                        {i.number ?? t('invoices.status.DRAFT')}
                      </Link>
                    </td>
                    <td className="num px-3 py-3">
                      {new Date(i.issueDate).toLocaleDateString(tag, { timeZone: 'UTC' })}
                    </td>
                    <td className="px-3 py-3">{i.customer.name}</td>
                    <td className="num px-3 py-3 text-right">{money(i.totalCents, tag)}</td>
                    <td className="px-5 py-3">
                      <Chip tone={TONE[st]}>{t(`invoices.status.${st}`)}</Chip>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Panel>
      {creating && <NewInvoice open onClose={() => setCreating(false)} />}
    </>
  );
}
