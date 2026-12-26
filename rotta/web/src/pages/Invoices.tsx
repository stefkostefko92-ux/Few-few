import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { useCustomers } from '@/api/queries';
import { useBillableTrips, useCreateInvoice, useInvoices, type Invoice } from '@/api/invoices';
import { useModule } from '@/api/modules';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { SelectField } from '@/ui/Field';
import { SearchField } from '@/ui/SearchField';
import { Chip, Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Фактурите по година (SPEC инв. 71); нова — от курсовете на един възложител. */
export function invoiceState(i: Invoice): 'DRAFT' | 'ISSUED' | 'SENT' | 'PAID' {
  if (i.status === 'DRAFT') return 'DRAFT';
  if (i.paidAt) return 'PAID';
  return i.sentAt ? 'SENT' : 'ISSUED';
}
const TONE = { DRAFT: 'muted', ISSUED: 'live', SENT: 'sky', PAID: 'ok' } as const;
/** The server's bound for one invoice (`routes/invoices.ts`). */
const MAX_TRIPS = 200;
/** Invoices are kept ten years (art. 2220 c.c.), so the list reaches that far back. */
const YEARS_BACK = 10;
const ERR: Record<string, MessageKey> = {
  TRIP_INVOICED: 'invoices.err.TRIP_INVOICED',
  TRIP_NO_PRICE: 'invoices.err.TRIP_NO_PRICE',
  TRIP_CUSTOMER: 'invoices.err.TRIP_CUSTOMER',
};

function NewInvoice({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, tag } = useI18n();
  const navigate = useNavigate();
  const customers = useCustomers();
  const [customerId, setCustomer] = useState<string | null>(null);
  const trips = useBillableTrips(customerId);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const create = useCreateInvoice();
  const [error, setError] = useState<MessageKey | null>(null);
  const full = picked.size >= MAX_TRIPS;
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else if (n.size < MAX_TRIPS) n.add(id);
      return n;
    });
  const pickFirst = () =>
    setPicked(new Set((trips.data ?? []).slice(0, MAX_TRIPS).map((tr) => tr.id)));

  async function submit() {
    if (!customerId || !picked.size) return;
    setError(null);
    try {
      const inv = await create.mutateAsync({ customerId, tripIds: [...picked] });
      onClose();
      void navigate(`/fatture/${inv.id}`);
    } catch (e) {
      setError((e instanceof ApiError ? ERR[e.code] : undefined) ?? errorKey(e));
      if (e instanceof ApiError && e.code !== 'TRIP_NO_PRICE' && ERR[e.code]) {
        // Someone else invoiced or moved a trip: the list is read again and the choice keeps what is still there.
        const fresh = new Set((await trips.refetch()).data?.map((tr) => tr.id) ?? []);
        setPicked((prev) => new Set([...prev].filter((id) => fresh.has(id))));
      }
    }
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
          onChange={(e) => (
            setCustomer(e.target.value || null),
            setPicked(new Set()),
            setError(null)
          )}
        >
          <option value="">—</option>
          {(customers.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        {customers.isError && <QueryState query={customers} />}
        {customerId && <QueryState query={trips} />}
        {customerId && trips.data && (
          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">
              {t('invoices.billable')}
            </legend>
            {trips.data.length > 1 && (
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
                <span aria-live="polite">
                  {t('invoices.picked', { n: picked.size, max: MAX_TRIPS })}
                </span>
                <Button
                  small
                  variant="ghost"
                  onClick={() => (picked.size ? setPicked(new Set()) : pickFirst())}
                >
                  {picked.size ? t('invoices.pickNone') : t('invoices.pickAll')}
                </Button>
              </div>
            )}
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
                        disabled={full && !picked.has(tr.id)}
                        onChange={() => toggle(tr.id)}
                      />
                      <span className="num w-24">
                        {new Date(tr.date).toLocaleDateString(tag, { timeZone: 'UTC' })}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{tr.reference ?? '—'}</span>
                      <span className="num font-semibold">{money(tr.priceCents ?? 0, tag)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        )}
        {full && <Notice tone="info">{t('invoices.max', { max: MAX_TRIPS })}</Notice>}
        {error && <Notice tone="error">{t(error)}</Notice>}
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
  const thisYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const list = useInvoices(year);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  // „Da completare“ (SPEC инв. 90): издадените с ред, в който делът на горивото не е посочен.
  const [onlyFuel, setOnlyFuel] = useState(false);
  // Получените фактури (SPEC инв. 106) — връзката е само при включен модул SDI.
  const sdiOn = useModule('SDI').row?.enabled === true;
  const fuelPending = (list.data ?? []).filter((i) => i.fuelPending).length;
  const rows = (list.data ?? []).filter(
    (i) =>
      (!onlyFuel || i.fuelPending) &&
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
          {Array.from({ length: YEARS_BACK + 1 }, (_, i) => thisYear - i).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </SelectField>
        {(fuelPending > 0 || onlyFuel) && (
          <Button
            icon="Warning"
            aria-pressed={onlyFuel}
            variant={onlyFuel ? 'primary' : 'secondary'}
            onClick={() => setOnlyFuel(!onlyFuel)}
          >
            {t('invoices.onlyFuelPending')} ({fuelPending})
          </Button>
        )}
        {sdiOn && (
          <Link
            to="/fatture/ricevute"
            className="font-semibold text-sky-ink underline underline-offset-2"
          >
            {t('sdi.inbox.link')}
          </Link>
        )}
        <Button variant="primary" icon="Add" onClick={() => setCreating(true)}>
          {t('invoices.new')}
        </Button>
      </PageHeader>
      <QueryState query={list} className="mb-4" />
      <Panel className="overflow-x-auto">
        {list.data && list.data.length === 0 && (
          <Empty icon="Description" text={t('invoices.empty')} />
        )}
        {list.data && list.data.length > 0 && rows.length === 0 && (
          <Empty
            icon="Search"
            text={
              onlyFuel && !query.trim()
                ? t('invoices.noFuelPending')
                : t('common.noMatches', { q: query.trim() })
            }
          />
        )}
        {rows.length > 0 && (
          <table className="w-full min-w-[560px] text-[14px]">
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
                      <span className="flex flex-wrap gap-1">
                        <Chip tone={TONE[st]}>{t(`invoices.status.${st}`)}</Chip>
                        {i.fuelPending && <Chip tone="live">{t('invoices.fuelPending')}</Chip>}
                      </span>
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
