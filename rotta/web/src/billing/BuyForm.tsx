import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { isRevolutCheckout, useCheckout, useQuote, type Billing, type Quote } from '@/api/billing';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money } from '@/lib/format';
import { leaveTo } from '@/lib/leave';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { TermsCheck } from './TermsCheck';

/** Данните за фактурата, сумата от сървъра и пренасочването към Revolut (SPEC инв. 66). Само за OWNER. */

const ERRORS: Record<string, MessageKey> = {
  VAT_NOT_SUPPORTED: 'bill.err.VAT_NOT_SUPPORTED',
  VIES_UNAVAILABLE: 'bill.err.VIES_UNAVAILABLE',
  PLAN_TOO_SMALL: 'bill.err.PLAN_TOO_SMALL',
  BILLING_OFF: 'bill.off',
  TERMS_MISSING: 'bill.off',
  TERMS_CHANGED: 'bill.err.TERMS_CHANGED',
  NO_SUBSCRIPTION_NEEDED: 'bill.unlimited',
  RATE_LIMITED: 'bill.err.RATE_LIMITED',
  REVOLUT_UNAVAILABLE: 'bill.err.REVOLUT_UNAVAILABLE',
};

export function BuyForm({
  planId,
  buyer,
  terms,
}: {
  planId: string | null;
  buyer: Billing['buyer'];
  terms: Billing['terms'];
}) {
  const { t, tag } = useI18n();
  const quote = useQuote();
  const checkout = useCheckout();
  const [vatNumber, setVat] = useState(buyer.vatNumber);
  const [billingName, setName] = useState(buyer.billingName);
  const [billingAddress, setAddress] = useState(buyer.billingAddress);
  const [priced, setPriced] = useState<{ key: string; q: Quote } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const body = planId
    ? {
        planId,
        vatNumber: vatNumber.trim(),
        billingName: billingName.trim(),
        billingAddress: billingAddress.trim(),
      }
    : null;
  const key = JSON.stringify(body);
  // Офертата важи само за същите план и данни.
  const current = priced && priced.key === key ? priced.q : null;

  const fail = (e: unknown) => {
    const code = e instanceof ApiError ? ERRORS[e.code] : undefined;
    // 404: the plan was switched off meanwhile.
    const gone = e instanceof ApiError && e.status === 404 ? 'bill.err.planGone' : undefined;
    setError(t(code ?? gone ?? errorKey(e)));
  };

  async function price(e: FormEvent) {
    e.preventDefault();
    if (!body) return;
    setError(null);
    try {
      setPriced({ key, q: await quote.mutateAsync(body) });
    } catch (err) {
      fail(err);
    }
  }

  async function pay() {
    if (!body) return;
    setError(null);
    try {
      const out = await checkout.mutateAsync(
        terms ? { ...body, termsVersion: terms.version } : body,
      );
      if (!isRevolutCheckout(out.checkoutUrl)) throw new ApiError(502, 'REVOLUT_UNAVAILABLE');
      setLeaving(true);
      leaveTo(out.checkoutUrl);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <form onSubmit={price} className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <TextField
          label={t('bill.vat')}
          hint={t('bill.vatHint')}
          required
          autoComplete="off"
          className="num"
          minLength={4}
          maxLength={20}
          value={vatNumber}
          onChange={(e) => setVat(e.target.value.toUpperCase())}
        />
        <TextField
          label={t('bill.name')}
          required
          minLength={2}
          maxLength={200}
          autoComplete="organization"
          value={billingName}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label={t('bill.address')}
          required
          minLength={5}
          maxLength={300}
          autoComplete="street-address"
          className="md:col-span-2"
          value={billingAddress}
          onChange={(e) => setAddress(e.target.value)}
        />
      </div>
      <div>
        <Button
          type="submit"
          icon="Payments"
          disabled={!planId || quote.isPending}
          aria-describedby={planId ? undefined : 'buy-pick-plan'}
        >
          {t('bill.quote')}
        </Button>
        {!planId && (
          <p id="buy-pick-plan" className="mt-2 text-[13px] text-ink-3">
            {t('bill.pickPlan')}
          </p>
        )}
      </div>
      {current && (
        <div className="rounded-2xl border border-line bg-road p-4" data-testid="quote">
          <dl className="num grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-[15px]">
            <dt className="text-ink-2">{t('bill.net')}</dt>
            <dd className="text-right">{money(current.netCents, tag)}</dd>
            <dt className="text-ink-2">{t('bill.vatAmount')}</dt>
            <dd className="text-right">
              {current.regime === 'REVERSE_CHARGE'
                ? t('bill.vatReverse')
                : money(current.vatCents, tag)}
            </dd>
            <dt className="font-bold">{t('bill.total')}</dt>
            <dd className="text-right text-[20px] font-extrabold">
              {money(current.totalCents, tag)}
            </dd>
          </dl>
          <p className="mt-3 text-[13px] text-ink-2">{t(`bill.regime.${current.regime}`)}</p>
          {current.viesName && (
            <p className="text-[13px] text-ink-3">
              {t('bill.viesName', { name: current.viesName })}
            </p>
          )}
          {body && (
            // The summary repeats what goes on the invoice: last chance to correct it (Dir. 2000/31, Art. 11(2)).
            <p className="mt-2 text-[13px] text-ink-2">
              {t('bill.invoiceTo', {
                name: body.billingName,
                vat: /^\d+$/.test(current.vatNumber)
                  ? t('bill.eik', { eik: current.vatNumber })
                  : current.vatNumber,
                address: body.billingAddress,
              })}
            </p>
          )}
          {terms && (
            <div className="mt-4">
              <TermsCheck terms={terms} checked={accepted} onChange={setAccepted} />
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              icon="OpenInNew"
              disabled={checkout.isPending || leaving || (terms !== null && !accepted)}
              onClick={() => void pay()}
            >
              {checkout.isPending || leaving ? t('bill.paying') : t('bill.pay')}
            </Button>
            <span className="text-[13px] text-ink-3">{t('bill.invoiceNote')}</span>
          </div>
        </div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}
