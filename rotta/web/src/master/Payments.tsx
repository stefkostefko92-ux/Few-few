import { useState } from 'react';
import type { PaymentStatus } from '@/api/billing';
import { useDisputes, useMasterPayments, type MasterPayment } from '@/api/master-billing';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, money, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Chip, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { CreditNoteDialog, InvoiceDialog, RefundDialog } from './PaymentDialogs';

/**
 * Плащанията (SPEC инв. 66): „Da fatturare“ и кредитните известия със срока, всички плащания, връщане, спорове. Докато списъкът не е
 * дошъл, никъде не пише „нищо“ — празно е само след отговор (M24).
 */

const TONE: Record<PaymentStatus, 'ok' | 'danger' | 'muted' | 'sky' | 'live'> = {
  PENDING: 'sky',
  COMPLETED: 'ok',
  FAILED: 'danger',
  CANCELLED: 'muted',
  EXPIRED: 'muted',
  TO_REVIEW: 'live',
  REFUNDED: 'muted',
};
const REVIEW: Record<string, MessageKey> = {
  ORDER_MISMATCH: 'master.pay.review.ORDER_MISMATCH',
  CLOSING: 'master.pay.review.CLOSING',
  NO_COMPANY: 'master.pay.review.NO_COMPANY',
  UNREAD: 'master.pay.review.UNREAD',
  PAID_AFTER_CLOSE: 'master.pay.review.PAID_AFTER_CLOSE',
};

/** Документите със срок (SPEC инв. 66): фактурата до 5 дни от плащането, кредитното известие до 5 дни от връщането. */
function DueList({
  rows,
  due,
  cents,
  title,
  what,
  empty,
  action,
  onPick,
}: {
  rows: MasterPayment[];
  due: (p: MasterPayment) => string | null;
  cents: (p: MasterPayment) => number;
  title: MessageKey;
  what: MessageKey;
  /** Без текст — празният списък не се показва. */
  empty: MessageKey | null;
  action: MessageKey;
  onPick: (p: MasterPayment) => void;
}) {
  const { t, tag } = useI18n();
  const list = rows.filter((p) => due(p)).sort((a, b) => due(a)!.localeCompare(due(b)!));
  // Срокът е последният ден в Рим: днешният още не е закъснял.
  const today = todayIso();
  if (list.length === 0 && !empty) return null;
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t(title)}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t(what)}</p>
      {list.length === 0 ? (
        empty && <p className="text-ink-2">{t(empty)}</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((p) => {
            const at = due(p)!;
            const late = at < today;
            const day = dayLabel(at, tag, { weekday: undefined, year: 'numeric' });
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="num flex flex-wrap items-center gap-3 text-[14px]">
                  <span className="font-semibold">{p.companyName}</span>
                  <span>{money(cents(p), tag)}</span>
                  <Chip tone={late ? 'danger' : 'live'}>
                    {late ? t('master.pay.overdue', { at: day }) : t('master.pay.due', { at: day })}
                  </Chip>
                </span>
                <Button small variant="primary" icon="Description" onClick={() => onPick(p)}>
                  {t(action)}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Disputes() {
  const { t, tag } = useI18n();
  const list = useDisputes();
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('master.pay.disputes')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('master.pay.disputesWhat')}</p>
      <QueryState query={list} />
      {list.data?.length === 0 && <p className="text-ink-2">{t('master.pay.noDisputes')}</p>}
      {list.data && list.data.length > 0 && (
        <ul className="divide-y divide-line">
          {list.data.map((d) => (
            <li key={d.id} className="num flex flex-wrap items-center gap-3 py-3 text-[14px]">
              <span className="font-semibold">{d.payment?.companyName ?? d.revolutDisputeId}</span>
              {d.amountCents !== null && <span>{money(d.amountCents, tag)}</span>}
              <Chip tone="danger">{d.state}</Chip>
              {(!d.dueAt || !d.payment) && <Chip tone="live">{t('master.pay.checkRevolut')}</Chip>}
              {d.reason && <span className="text-ink-2">{d.reason}</span>}
              {d.dueAt && (
                <span className="text-ink-2">
                  {t('master.pay.respondBy', { at: new Date(d.dueAt).toLocaleDateString(tag) })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Payments() {
  const { t, tag } = useI18n();
  const list = useMasterPayments();
  const [invoice, setInvoice] = useState<MasterPayment | null>(null);
  const [refund, setRefund] = useState<MasterPayment | null>(null);
  const [note, setNote] = useState<MasterPayment | null>(null);
  const rows = list.data ?? [];
  const day = (iso: string) => new Date(iso).toLocaleDateString(tag);
  return (
    <div className="flex flex-col gap-6">
      <QueryState query={list} />
      {list.data && (
        <DueList
          rows={rows}
          due={(p) => p.invoiceDue}
          cents={(p) => p.totalCents}
          title="master.pay.toInvoice"
          what="master.pay.toInvoiceWhat"
          empty="master.pay.nothingToInvoice"
          action="master.pay.invoice"
          onPick={setInvoice}
        />
      )}
      {list.data && (
        <DueList
          rows={rows}
          due={(p) => p.creditNoteDue}
          cents={(p) => p.refundedCents ?? p.totalCents}
          title="master.pay.toCreditNote"
          what="master.pay.toCreditNoteWhat"
          empty={null}
          action="master.pay.creditNote"
          onPick={setNote}
        />
      )}
      <Panel className="overflow-x-auto p-6">
        <h2 className="mb-3 text-lg font-bold">{t('master.pay.all')}</h2>
        {!list.data ? null : rows.length === 0 ? (
          <p className="text-ink-2">{t('master.pay.none')}</p>
        ) : (
          <table className="num w-full min-w-[720px] text-[14px]">
            <thead className="text-left text-[12px] text-ink-3">
              <tr>
                <th className="py-1 font-semibold">{t('bill.col.date')}</th>
                <th className="py-1 font-semibold">{t('master.co.name')}</th>
                <th className="py-1 pr-6 text-right font-semibold">{t('bill.col.total')}</th>
                <th className="py-1 font-semibold">{t('bill.col.state')}</th>
                <th className="py-1 font-semibold">{t('bill.col.invoice')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((p) => (
                <tr key={p.id}>
                  <td className="py-2">{day(p.createdAt)}</td>
                  <td className="py-2">
                    <span className="font-semibold">{p.companyName}</span>
                    {p.environment === 'SANDBOX' && (
                      <span className="ml-2 text-[12px] text-ink-3">Sandbox</span>
                    )}
                    {p.reviewReason && REVIEW[p.reviewReason] && (
                      <span className="block text-[12px] text-ink-2">
                        {t(REVIEW[p.reviewReason]!)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-6 text-right font-semibold">
                    {money(p.totalCents, tag)}
                    {p.refundedCents !== null && (
                      <span className="block text-[12px] font-normal text-ink-2">
                        {t('master.pay.refunded', { amount: money(p.refundedCents, tag) })}
                      </span>
                    )}
                  </td>
                  <td className="py-2">
                    <Chip tone={TONE[p.status]}>{t(`bill.status.${p.status}`)}</Chip>
                  </td>
                  <td className="py-2 text-ink-2">
                    {p.invoiceNumber && p.invoiceDate
                      ? `${p.invoiceNumber} · ${day(p.invoiceDate)}`
                      : '—'}
                    {p.creditNoteNumber && p.creditNoteDate && (
                      <span className="block text-[12px]">
                        {t('master.pay.creditNoteShort', {
                          number: p.creditNoteNumber,
                          at: day(p.creditNoteDate),
                        })}
                      </span>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {(p.status === 'COMPLETED' ||
                      (p.status === 'TO_REVIEW' && p.reviewReason !== 'UNREAD')) && (
                      <Button small variant="ghost" onClick={() => setRefund(p)}>
                        {t('master.pay.refund')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
      <Disputes />
      {invoice && <InvoiceDialog p={invoice} onClose={() => setInvoice(null)} />}
      {refund && <RefundDialog p={refund} onClose={() => setRefund(null)} />}
      {note && <CreditNoteDialog p={note} onClose={() => setNote(null)} />}
    </div>
  );
}
