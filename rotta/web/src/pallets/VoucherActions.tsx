import { useState, type FormEvent } from 'react';
import { useVoucherAction, type Voucher, type VoucherAction } from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { parseEuroToCents, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { palletError } from './labels';

export type ActionKind = VoucherAction['action'];

const TITLE: Record<ActionKind, MessageKey> = {
  return: 'pal.act.return',
  request: 'pal.act.request',
  pay: 'pal.act.pay',
  cancel: 'pal.act.cancel',
};
const ASK: Record<ActionKind, MessageKey> = {
  return: 'pal.ask.return',
  request: 'pal.ask.request',
  pay: 'pal.ask.pay',
  cancel: 'pal.ask.cancel',
};

/** При издадения ваучер „искането“ е полученото от държателя (ал. 5), при получения — изпратеното от нас. */
export const actionTitle = (kind: ActionKind, direction: Voucher['direction']): MessageKey =>
  kind === 'request' && direction === 'ISSUED' ? 'pal.act.requestReceived' : TITLE[kind];
const actionAsk = (kind: ActionKind, direction: Voucher['direction']): MessageKey =>
  kind === 'request' && direction === 'ISSUED' ? 'pal.ask.requestReceived' : ASK[kind];

/**
 * Едно действие върху отворен ваучер (SPEC инв. 100): върнати палети, искане за връщане (изпратено или
 * получено), платена стойност или анулиране с причина. Сървърът проверява пак правата, състоянието и сумите.
 */
export function VoucherActionDialog({
  voucher,
  kind,
  onClose,
}: {
  voucher: Voucher;
  kind: ActionKind;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const act = useVoucherAction(voucher.id);
  const left = voucher.quantity - voucher.returnedQty;
  const [qty, setQty] = useState(String(left));
  const [date, setDate] = useState(todayIso());
  const [amount, setAmount] = useState(
    voucher.indicative ? (voucher.indicative.cents / 100).toFixed(2).replace('.', ',') : '',
  );
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);

  const n = /^\d{1,5}$/.test(qty.trim()) ? Number(qty.trim()) : null;
  // Таванът е като на сървъра: 1 000 000 € (ваучер до 10 000 палета).
  const cents = parseEuroToCents(amount, 100_000_000);
  const action: VoucherAction | null =
    kind === 'return'
      ? n !== null && n >= 1 && n <= left
        ? { action: 'return', body: { quantity: n } }
        : null
      : kind === 'request'
        ? date
          ? { action: 'request', body: { requestedOn: date } }
          : null
        : kind === 'pay'
          ? cents !== null && cents > 0 && date
            ? { action: 'pay', body: { cents, paidOn: date } }
            : null
          : reason.trim()
            ? { action: 'cancel', body: { reason: reason.trim() } }
            : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!action) return;
    try {
      await act.mutateAsync(action);
      onClose();
    } catch {
      // the message below comes from act.error
    }
  }

  const bad = tried && !action ? t('error.validation') : null;
  return (
    <Dialog
      open
      title={t(actionTitle(kind, voucher.direction))}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t(actionAsk(kind, voucher.direction))}</p>
        {kind === 'return' && (
          <TextField
            label={t('pal.qty')}
            className="num"
            inputMode="numeric"
            hint={t('pal.progress', { n: voucher.returnedQty, total: voucher.quantity })}
            value={qty}
            error={bad}
            onChange={(e) => setQty(e.target.value)}
          />
        )}
        {kind === 'pay' && (
          <TextField
            label={t('pal.amount')}
            className="num"
            inputMode="decimal"
            value={amount}
            error={bad}
            onChange={(e) => setAmount(e.target.value)}
          />
        )}
        {(kind === 'request' || kind === 'pay') && (
          <TextField
            label={t('pal.date')}
            type="date"
            className="num"
            max={todayIso()}
            value={date}
            error={kind === 'request' ? bad : null}
            onChange={(e) => setDate(e.target.value)}
          />
        )}
        {kind === 'cancel' && (
          <TextField
            label={t('pal.reason')}
            maxLength={300}
            value={reason}
            error={bad}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
        {act.error && <Notice tone="error">{palletError(t, act.error)}</Notice>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            type="submit"
            variant={kind === 'cancel' ? 'danger' : 'primary'}
            disabled={act.isPending}
          >
            {t('pal.confirm')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
