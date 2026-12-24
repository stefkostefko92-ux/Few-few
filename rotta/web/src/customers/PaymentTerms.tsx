import { useState, type FormEvent } from 'react';
import { errorKey } from '@/api/errors';
import { useSavePaymentTerms } from '@/api/payments';
import { useI18n } from '@/i18n/I18n';
import { wholeWithin } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * Условията на плащане на клиента (SPEC инв. 95): дни от датата на фактурата, по избор от края на месеца. От тях
 * идва падежът на новите фактури; над 60 дни сървърът връща предупреждение (чл. 83-bis, ал. 12), не отказ.
 */
export function PaymentTerms({
  customer,
}: {
  customer: { id: string; paymentDays?: number | null; paymentEndOfMonth?: boolean };
}) {
  const { t } = useI18n();
  const save = useSavePaymentTerms(customer.id);
  const [days, setDays] = useState(
    customer.paymentDays == null ? '' : String(customer.paymentDays),
  );
  const [endOfMonth, setEndOfMonth] = useState(customer.paymentEndOfMonth ?? false);
  const [invalid, setInvalid] = useState(false);
  const [warnings, setWarnings] = useState<string[] | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = days.trim();
    const bad = v !== '' && !wholeWithin(v, 0, 365);
    setInvalid(bad);
    setWarnings(null);
    if (bad) return;
    try {
      setWarnings(
        await save.mutateAsync({
          paymentDays: v === '' ? null : Number(v),
          paymentEndOfMonth: endOfMonth,
        }),
      );
    } catch {
      // The error is shown from the mutation below.
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl bg-road p-4">
      <h3 className="font-bold">{t('terms.title')}</h3>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label={t('terms.days')}
          inputMode="numeric"
          className="num"
          maxLength={3}
          value={days}
          hint={t('terms.hint')}
          error={invalid ? t('error.validation') : null}
          onChange={(e) => setDays(e.target.value)}
        />
        <label className="flex items-center gap-3 sm:pt-6">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--sky-ink)]"
            checked={endOfMonth}
            onChange={(e) => setEndOfMonth(e.target.checked)}
          />
          <span className="font-semibold">{t('terms.eom')}</span>
        </label>
      </div>
      {warnings?.includes('DUE_OVER_60') && <Notice>{t('terms.warn.DUE_OVER_60')}</Notice>}
      {warnings && !warnings.length && <Notice tone="ok">{t('terms.saved')}</Notice>}
      {save.error && <Notice tone="error">{t(errorKey(save.error))}</Notice>}
      <div className="flex justify-end">
        <Button type="submit" icon="Check" disabled={save.isPending}>
          {t('terms.save')}
        </Button>
      </div>
    </form>
  );
}
