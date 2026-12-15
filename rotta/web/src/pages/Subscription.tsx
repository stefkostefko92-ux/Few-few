import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useBilling, useCheckPayment, type Billing, type PaymentStatus } from '@/api/billing';
import { can, useSession } from '@/app/session';
import { BuyForm } from '@/billing/BuyForm';
import { PlanPicker } from '@/billing/PlanPicker';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { COMPANY_TZ, money } from '@/lib/format';
import { Chip, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** „Abbonamento“ (SPEC инв. 66): състоянието, плановете, плащането през Revolut и историята. */

const UUID = /^[0-9a-f-]{36}$/i;
const TONE: Record<PaymentStatus, 'ok' | 'danger' | 'muted' | 'sky' | 'live'> = {
  PENDING: 'sky',
  COMPLETED: 'ok',
  FAILED: 'danger',
  CANCELLED: 'muted',
  EXPIRED: 'muted',
  TO_REVIEW: 'live',
  REFUNDED: 'muted',
};

/** UNCHECKED: the check after Revolut failed (offline, limit); the server's reconciliation still settles it. */
type Return = PaymentStatus | 'UNCHECKED';

function returnText(status: Return): MessageKey {
  if (status === 'UNCHECKED') return 'bill.return.unchecked';
  if (status === 'COMPLETED' || status === 'PENDING' || status === 'TO_REVIEW') {
    return `bill.return.${status}`;
  }
  return 'bill.return.failed';
}

/** Връщането от Revolut: една сверка за плащането от адреса, после адресът се чисти. */
function useReturn(): Return | null {
  const [params, setParams] = useSearchParams();
  const check = useCheckPayment();
  const asked = useRef(false);
  const [status, setStatus] = useState<Return | null>(null);
  const id = params.get('pagamento');
  useEffect(() => {
    if (!id || asked.current) return;
    asked.current = true;
    setParams({}, { replace: true });
    if (UUID.test(id))
      check.mutate(id, {
        onSuccess: (r) => setStatus(r.status),
        onError: () => setStatus('UNCHECKED'),
      });
  }, [id, check, setParams]);
  return status;
}

function State({ b }: { b: Billing }) {
  const { t, tag } = useI18n();
  const s = b.subscription;
  const at = s.until ? new Date(s.until).toLocaleDateString(tag, { timeZone: COMPANY_TZ }) : '';
  return (
    <Panel className="flex flex-wrap items-baseline justify-between gap-4 p-6">
      <p
        className={`text-[20px] font-bold ${s.kind === 'expired' ? 'text-danger' : ''}`}
        role={s.kind === 'expired' ? 'alert' : undefined}
      >
        {t(`bill.state.${s.kind}`, { at })}
      </p>
      <p className="num text-[15px] text-ink-2">
        {b.maxDrivers === null
          ? t('bill.drivers', { n: b.drivers })
          : t('bill.driversOf', { n: b.drivers, max: b.maxDrivers })}
      </p>
    </Panel>
  );
}

function History({ b }: { b: Billing }) {
  const { t, tag } = useI18n();
  const day = (iso: string) => new Date(iso).toLocaleDateString(tag);
  return (
    <Panel className="overflow-x-auto p-6">
      <h2 className="mb-3 text-lg font-bold">{t('bill.history')}</h2>
      {b.payments.length === 0 ? (
        <p className="text-ink-2">{t('bill.noPayments')}</p>
      ) : (
        <table className="num w-full min-w-[560px] text-[14px]">
          <thead className="text-left text-[12px] text-ink-3">
            <tr>
              <th className="py-1 font-semibold">{t('bill.col.date')}</th>
              <th className="py-1 font-semibold">{t('bill.col.period')}</th>
              <th className="py-1 pr-6 text-right font-semibold">{t('bill.col.total')}</th>
              <th className="py-1 font-semibold">{t('bill.col.state')}</th>
              <th className="py-1 font-semibold">{t('bill.col.invoice')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {b.payments.map((p) => (
              <tr key={p.id}>
                <td className="py-2">{day(p.createdAt)}</td>
                <td className="py-2">
                  {p.periodFrom && p.periodTo
                    ? t('bill.period', { from: day(p.periodFrom), to: day(p.periodTo) })
                    : '—'}
                </td>
                <td className="py-2 pr-6 text-right font-semibold">{money(p.totalCents, tag)}</td>
                <td className="py-2">
                  <Chip tone={TONE[p.status]}>{t(`bill.status.${p.status}`)}</Chip>
                </td>
                <td className="py-2 text-ink-2">
                  {p.invoiceNumber && p.invoiceDate
                    ? `${p.invoiceNumber} · ${day(p.invoiceDate)}`
                    : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

export function Subscription() {
  const { t } = useI18n();
  const me = useSession();
  const allowed = Boolean(me.company) && can(me, 'ADMIN');
  const billing = useBilling(allowed);
  const back = useReturn();
  const [planId, setPlan] = useState<string | null>(null);
  if (!allowed) return <Notice tone="error">{t('error.forbidden')}</Notice>;
  const b = billing.data;
  const owner = me.role === 'OWNER' && !me.support;
  return (
    <>
      <PageHeader title={t('bill.title')} />
      <div className="flex flex-col gap-6">
        {back && (
          <Notice
            tone={
              back === 'COMPLETED'
                ? 'ok'
                : back === 'PENDING' || back === 'TO_REVIEW' || back === 'UNCHECKED'
                  ? 'info'
                  : 'error'
            }
          >
            {t(returnText(back))}
          </Notice>
        )}
        <QueryState query={billing} />
        {b && (
          <>
            <State b={b} />
            {b.subscription.kind === 'unlimited' ? (
              <Notice>{t('bill.unlimited')}</Notice>
            ) : !b.enabled ? (
              <Notice>{t('bill.off')}</Notice>
            ) : (
              <Panel className="p-6">
                <h2 className="mb-4 text-lg font-bold">{t('bill.plans')}</h2>
                {b.plans.length === 0 ? (
                  <p className="text-ink-2">{t('bill.noPlans')}</p>
                ) : (
                  <PlanPicker
                    plans={b.plans}
                    drivers={b.drivers}
                    value={planId}
                    onChange={setPlan}
                  />
                )}
                <h2 className="mt-8 mb-4 text-lg font-bold">{t('bill.buyer')}</h2>
                {owner ? (
                  <BuyForm planId={planId} buyer={b.buyer} terms={b.terms} />
                ) : (
                  <p className="text-ink-2">{t('bill.ownerOnly')}</p>
                )}
              </Panel>
            )}
            <History b={b} />
          </>
        )}
      </div>
    </>
  );
}
