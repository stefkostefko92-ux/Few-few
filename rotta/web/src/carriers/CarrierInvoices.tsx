import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useAddCarrierInvoice,
  useCarrierInvoices,
  useDeleteCarrierInvoice,
  useMarkCarrierInvoicePaid,
  type Carrier,
  type CarrierInvoice,
} from '@/api/carriers';
import { errorKey } from '@/api/errors';
import { MAX_INVOICE_CENTS } from '@/api/payments';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, money, orNull, parseEuroToCents, todayIso } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Chip, Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

const ERRORS: Record<string, MessageKey> = {
  DUPLICATE: 'car.err.DUPLICATE',
  FUTURE_DATE: 'car.err.FUTURE_DATE',
  BEFORE_ISSUE: 'car.err.BEFORE_ISSUE',
  DUE_BEFORE_ISSUE: 'car.err.DUE_BEFORE_ISSUE',
};
const carrierError = (e: unknown): MessageKey =>
  (e instanceof ApiError ? ERRORS[e.code] : undefined) ?? errorKey(e);

/**
 * Фактурите на един подизпълнител (SPEC инв. 95): падежът по подразбиране е датата + 60 дни (чл. 83-bis, ал. 12),
 * платената се отбелязва с датата. Неплатените излизат в Scadenze → „Da pagare“.
 */
export function CarrierInvoices({ carrier, onClose }: { carrier: Carrier; onClose: () => void }) {
  const { t, tag } = useI18n();
  const list = useCarrierInvoices(carrier.id);
  const add = useAddCarrierInvoice(carrier.id);
  const paid = useMarkCarrierInvoicePaid(carrier.id);
  const remove = useDeleteCarrierInvoice(carrier.id);
  const [number, setNumber] = useState('');
  const [issueDate, setIssueDate] = useState(todayIso());
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState({ number: false, amount: false });
  const [error, setError] = useState<MessageKey | null>(null);
  const [deleting, setDeleting] = useState<CarrierInvoice | null>(null);
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cents = parseEuroToCents(amount, MAX_INVOICE_CENTS);
    const next = { number: !number.trim(), amount: cents === null || cents === 0 };
    setInvalid(next);
    if (next.number || next.amount || cents === null || !issueDate) return;
    try {
      await add.mutateAsync({
        number: number.trim(),
        issueDate,
        amountCents: cents,
        ...(dueDate ? { dueDate } : {}),
        note: orNull(note),
      });
      setNumber('');
      setAmount('');
      setDueDate('');
      setNote('');
    } catch (err) {
      setError(carrierError(err));
    }
  }

  return (
    <Dialog
      open
      wide
      title={t('car.inv.title', { name: carrier.name })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <div className="flex flex-col gap-5">
        <QueryState query={list} />
        {list.data && list.data.length === 0 && <Notice>{t('car.inv.empty')}</Notice>}
        {list.data && list.data.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {list.data.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{i.number}</span>
                  <span className="num block text-[13px] text-ink-3">
                    {day(i.issueDate)} · {t('pay.dueOn', { date: day(i.dueDate) })}
                  </span>
                  {i.note && <span className="block text-[13px] text-ink-3">{i.note}</span>}
                </span>
                <span className="num font-semibold">{money(i.amountCents, tag)}</span>
                {i.warnings.includes('DUE_OVER_60') && (
                  <Chip tone="live">{t('car.inv.over60')}</Chip>
                )}
                {i.paidOn ? (
                  <Chip tone="ok">{t('car.inv.paidOn', { date: day(i.paidOn) })}</Chip>
                ) : (
                  <Button
                    small
                    icon="Check"
                    disabled={paid.isPending}
                    onClick={() => paid.mutate({ id: i.id, paidOn: todayIso() })}
                  >
                    {t('car.inv.markPaid')}
                  </Button>
                )}
                <IconButton
                  icon="Delete"
                  label={t('car.inv.delete')}
                  onClick={() => setDeleting(i)}
                />
              </li>
            ))}
          </ul>
        )}
        {paid.error && <Notice tone="error">{t(carrierError(paid.error))}</Notice>}
        <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl bg-road p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              label={t('car.inv.number')}
              required
              maxLength={40}
              value={number}
              error={invalid.number ? t('error.validation') : null}
              onChange={(e) => setNumber(e.target.value)}
            />
            <TextField
              label={t('car.inv.date')}
              type="date"
              required
              className="num"
              max={todayIso()}
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
            />
            <TextField
              label={t('car.inv.amount')}
              inputMode="decimal"
              className="num"
              required
              value={amount}
              error={invalid.amount ? t('error.validation') : null}
              onChange={(e) => setAmount(e.target.value)}
            />
            <TextField
              label={t('car.inv.due')}
              type="date"
              className="num"
              min={issueDate || undefined}
              hint={t('car.inv.dueHint')}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <TextField
            label={t('car.inv.note')}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {error && <Notice tone="error">{t(error)}</Notice>}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" icon="Add" disabled={add.isPending}>
              {t('car.inv.add')}
            </Button>
          </div>
        </form>
      </div>
      <Confirm
        open={deleting !== null}
        title={t('car.inv.delete')}
        text={t('car.inv.deleteConfirm')}
        action={t('car.inv.delete')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(errorKey(remove.error)) : null}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })
        }
      />
    </Dialog>
  );
}
