import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useMarkCreditNote,
  useMarkInvoiced,
  useMarkRefunded,
  type MasterPayment,
} from '@/api/master-billing';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, parseEuroToCents, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { ReauthDialog } from './Reauth';

/** Фактурата, връщането (цялото или част) и кредитното известие от мастър панела (SPEC инв. 66). */

/** Данните за фактурата: какво пише в нея и под какъв режим. */
function InvoiceData({ p }: { p: MasterPayment }) {
  const { t, tag } = useI18n();
  return (
    <div className="num rounded-2xl bg-road p-4 text-[14px]">
      <p className="font-semibold">{p.billingName}</p>
      <p>{/^\d+$/.test(p.vatNumber) ? t('bill.eik', { eik: p.vatNumber }) : p.vatNumber}</p>
      <p className="text-ink-2">{p.billingAddress}</p>
      {p.viesRequestId && (
        <p className="text-ink-3">{t('master.pay.vies', { id: p.viesRequestId })}</p>
      )}
      <p className="mt-2">
        {money(p.netCents, tag)} + {money(p.vatCents, tag)} = <b>{money(p.totalCents, tag)}</b>
      </p>
      <p className="text-[13px] text-ink-2">{t(`bill.regime.${p.vatRegime}`)}</p>
    </div>
  );
}

export function InvoiceDialog({ p, onClose }: { p: MasterPayment; onClose: () => void }) {
  const { t } = useI18n();
  const mark = useMarkInvoiced();
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await mark.mutateAsync({ id: p.id, invoiceNumber: number.trim(), invoiceDate: date });
      onClose();
    } catch {
      setError(t('error.validation'));
    }
  }
  return (
    <Dialog
      open
      title={t('master.pay.invoiceTitle', { name: p.companyName })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <InvoiceData p={p} />
        <TextField
          label={t('master.pay.invoiceNumber')}
          required
          maxLength={40}
          className="num"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <TextField
          label={t('master.pay.invoiceDate')}
          type="date"
          required
          className="num"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant="primary" icon="Check" disabled={mark.isPending}>
          {t('master.pay.invoice')}
        </Button>
      </form>
    </Dialog>
  );
}

export function RefundDialog({ p, onClose }: { p: MasterPayment; onClose: () => void }) {
  const { t, tag } = useI18n();
  const mark = useMarkRefunded();
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [cents, setCents] = useState<number | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function next(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // Празно — цялото плащане; иначе сума от 0,01 € до платеното.
    if (amount.trim()) {
      const c = parseEuroToCents(amount, 100_000_000);
      if (c === null || c < 1) return setError(t('error.validation'));
      if (c > p.totalCents) return setError(t('master.pay.err.REFUND_TOO_HIGH'));
      setCents(c);
    } else setCents(undefined);
    setAsking(true);
  }
  async function confirm(r: Reauth) {
    try {
      await mark.mutateAsync({ id: p.id, reason: reason.trim(), amountCents: cents, ...r });
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(
        t(
          code === 'REAUTH_FAILED'
            ? 'master.err.REAUTH_FAILED'
            : code === 'NOT_PAID'
              ? 'master.pay.err.NOT_PAID'
              : code === 'REFUND_TOO_HIGH'
                ? 'master.pay.err.REFUND_TOO_HIGH'
                : 'error.validation',
        ),
      );
    }
  }
  return (
    <>
      <Dialog
        open={!asking}
        title={t('master.pay.refundTitle', { name: p.companyName })}
        onClose={onClose}
        closeLabel={t('common.close')}
      >
        <form onSubmit={next} className="flex flex-col gap-4">
          <p className="text-[14px] text-ink-2">{t('master.pay.refundWhat')}</p>
          <TextField
            label={t('master.co.reason')}
            required
            minLength={3}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <TextField
            label={t('master.pay.refundAmount')}
            hint={t('master.pay.refundAmountHint', { total: money(p.totalCents, tag) })}
            inputMode="decimal"
            className="num"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {error && !asking && <Notice tone="error">{error}</Notice>}
          <Button type="submit" variant="danger" icon="History">
            {t('master.pay.refund')}
          </Button>
        </form>
      </Dialog>
      <ReauthDialog
        open={asking}
        busy={mark.isPending}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

const CREDIT_NOTE_ERR: Record<string, MessageKey> = {
  CREDIT_NOTE_EXISTS: 'master.pay.err.CREDIT_NOTE_EXISTS',
  NOT_REFUNDED: 'master.pay.err.NOT_REFUNDED',
  NO_INVOICE: 'master.pay.err.NO_INVOICE',
};

export function CreditNoteDialog({ p, onClose }: { p: MasterPayment; onClose: () => void }) {
  const { t, tag } = useI18n();
  const mark = useMarkCreditNote();
  const [number, setNumber] = useState('');
  const [date, setDate] = useState(todayIso());
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await mark.mutateAsync({ id: p.id, creditNoteNumber: number.trim(), creditNoteDate: date });
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(t(CREDIT_NOTE_ERR[code] ?? 'error.validation'));
    }
  }
  const invoice =
    p.invoiceNumber && p.invoiceDate
      ? `${p.invoiceNumber} · ${new Date(p.invoiceDate).toLocaleDateString(tag)}`
      : '—';
  return (
    <Dialog
      open
      title={t('master.pay.creditNoteTitle', { name: p.companyName })}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <InvoiceData p={p} />
        <p className="num text-[14px]">
          {t('master.pay.creditNoteData', {
            amount: money(p.refundedCents ?? p.totalCents, tag),
            vat: money(p.refundedVatCents ?? p.vatCents, tag),
            invoice,
          })}
        </p>
        <TextField
          label={t('master.pay.creditNoteNumber')}
          required
          maxLength={40}
          className="num"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
        <TextField
          label={t('master.pay.creditNoteDate')}
          type="date"
          required
          className="num"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" variant="primary" icon="Check" disabled={mark.isPending}>
          {t('master.pay.creditNote')}
        </Button>
      </form>
    </Dialog>
  );
}
