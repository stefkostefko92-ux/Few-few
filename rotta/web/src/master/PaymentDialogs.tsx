import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { useMarkInvoiced, useMarkRefunded, type MasterPayment } from '@/api/billing';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { money, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { ReauthDialog } from './Reauth';

/** Фактурата и връщането на плащане от мастър панела (SPEC инв. 66). */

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
  const { t } = useI18n();
  const mark = useMarkRefunded();
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm(r: Reauth) {
    try {
      await mark.mutateAsync({ id: p.id, reason: reason.trim(), ...r });
      onClose();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : '';
      setError(
        t(
          code === 'REAUTH_FAILED'
            ? 'master.err.REAUTH_FAILED'
            : code === 'NOT_PAID'
              ? 'master.pay.err.NOT_PAID'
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
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            setAsking(true);
          }}
          className="flex flex-col gap-4"
        >
          <p className="text-[14px] text-ink-2">{t('master.pay.refundWhat')}</p>
          <TextField
            label={t('master.co.reason')}
            required
            minLength={3}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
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
