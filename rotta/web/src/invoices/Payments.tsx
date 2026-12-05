import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import type { Invoice } from '@/api/invoices';
import { MAX_INVOICE_CENTS, useAddPayment, useDeletePayment } from '@/api/payments';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { centsToInput, dayLabel, money, parseEuroToCents, todayIso } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';

const PAY_ERRORS: Record<string, MessageKey> = {
  OVERPAID: 'pay.err.OVERPAID',
  BEFORE_ISSUE: 'pay.err.BEFORE_ISSUE',
  FUTURE_DATE: 'pay.err.FUTURE_DATE',
  NOT_ISSUED: 'pay.err.NOT_ISSUED',
};
const payError = (e: unknown): MessageKey =>
  (e instanceof ApiError ? PAY_ERRORS[e.code] : undefined) ?? errorKey(e);

/**
 * Плащанията по издадената фактура (SPEC инв. 95): дължимо, платено, остатък и редовете. Платена е, когато
 * остатъкът стигне нула — сървърът записва датата на последното плащане. Само MANAGER+ вижда фактурите.
 */
export function Payments({ inv }: { inv: Invoice }) {
  const { t, tag } = useI18n();
  const add = useAddPayment();
  const remove = useDeletePayment();
  const [paidOn, setPaidOn] = useState(todayIso());
  const [amount, setAmount] = useState(() => centsToInput(inv.outstandingCents));
  const [note, setNote] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cents = parseEuroToCents(amount, MAX_INVOICE_CENTS);
    setInvalid(cents === null || cents === 0);
    if (cents === null || cents === 0) return;
    try {
      const next = await add.mutateAsync({
        invoiceId: inv.id,
        paidOn,
        amountCents: cents,
        note: note.trim() || null,
      });
      setAmount(centsToInput(next.outstandingCents));
      setNote('');
    } catch (err) {
      setError(payError(err));
    }
  }

  const last = inv.payments.at(-1);
  return (
    <Panel className="flex flex-col gap-3 p-5">
      <h2 className="font-bold">{t('pay.receivedTitle')}</h2>
      <dl className="num grid grid-cols-[1fr_auto] gap-y-1 text-[14px]">
        <dt className="text-ink-3">{t('pay.due')}</dt>
        <dd>{money(inv.dueCents, tag)}</dd>
        <dt className="text-ink-3">{t('pay.paid')}</dt>
        <dd>{money(inv.paidCents, tag)}</dd>
        <dt className="font-bold">{t('pay.outstanding')}</dt>
        <dd className="font-bold">{money(inv.outstandingCents, tag)}</dd>
      </dl>
      {inv.splitPayment && <p className="text-[13px] text-ink-3">{t('pay.splitHint')}</p>}
      {inv.payments.length === 0 ? (
        <p className="text-[13px] text-ink-3">{t('pay.empty')}</p>
      ) : (
        <ul className="divide-y divide-line text-[14px]">
          {inv.payments.map((p) => (
            <li key={p.id} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="num">{day(p.paidOn)}</span>
                {p.note && <span className="block text-[12px] text-ink-3">{p.note}</span>}
              </span>
              <span className="num">{money(p.amountCents, tag)}</span>
              <IconButton icon="Delete" label={t('pay.remove')} onClick={() => setDeleting(p.id)} />
            </li>
          ))}
        </ul>
      )}
      {inv.outstandingCents === 0 && last ? (
        <Notice tone="ok">{t('pay.settled', { date: day(last.paidOn) })}</Notice>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-3">
          <TextField
            label={t('pay.date')}
            type="date"
            required
            className="num"
            min={inv.issueDate}
            max={todayIso()}
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
          />
          <TextField
            label={t('pay.amount')}
            inputMode="decimal"
            className="num"
            required
            value={amount}
            error={invalid ? t('error.validation') : null}
            onChange={(e) => setAmount(e.target.value)}
          />
          <TextField
            label={t('pay.note')}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          {error && <Notice tone="error">{t(error)}</Notice>}
          <Button type="submit" icon="Payments" disabled={add.isPending || !paidOn}>
            {t('pay.add')}
          </Button>
        </form>
      )}
      <Confirm
        open={deleting !== null}
        title={t('pay.remove')}
        text={t('pay.removeConfirm')}
        action={t('pay.remove')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={remove.isPending}
        error={remove.error ? t(errorKey(remove.error)) : null}
        onClose={() => {
          setDeleting(null);
          remove.reset();
        }}
        onConfirm={() =>
          deleting &&
          remove.mutate(
            { invoiceId: inv.id, paymentId: deleting },
            {
              onSuccess: (next) => {
                setDeleting(null);
                setAmount(centsToInput(next.outstandingCents));
              },
            },
          )
        }
      />
    </Panel>
  );
}
