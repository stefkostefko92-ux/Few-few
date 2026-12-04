import { useState, type FormEvent } from 'react';
import { useCreatePlan, useMasterPlans, useTogglePlan } from '@/api/billing';
import { errorKey } from '@/api/errors';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, parseEuroToCents } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** A whole number in [min, max]: the server's bounds (`master-billing.ts`). */
const within = (v: string, min: number, max: number): boolean =>
  /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;
/** A plan's price: 1 € to 100,000 € for the whole period (`master-billing.ts`, CHECK in the database). */
const PLAN_MAX_CENTS = 10_000_000;

/** Плановете (SPEC инв. 66): цена за целия период без ДДС; не се трият — изключват се. */
export function Plans() {
  const { t, tag } = useI18n();
  const plans = useMasterPlans();
  const create = useCreatePlan();
  const toggle = useTogglePlan();
  const [unlimited, setUnlimited] = useState(false);
  const [drivers, setDrivers] = useState('');
  const [months, setMonths] = useState('12');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [tried, setTried] = useState(false);
  const cents = parseEuroToCents(price, PLAN_MAX_CENTS);
  const bad = {
    drivers: !unlimited && !within(drivers, 1, 10_000),
    months: !within(months, 1, 36),
    price: cents === null || cents < 100,
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (bad.drivers || bad.months || cents === null || cents < 100) return;
    try {
      await create.mutateAsync({
        maxDrivers: unlimited ? null : Number(drivers),
        months: Number(months),
        priceCents: cents,
      });
      setDrivers('');
      setPrice('');
      setTried(false);
    } catch (err) {
      setError(errorKey(err));
    }
  }

  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('master.pay.plans')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('master.pay.plansWhat')}</p>
      <form
        onSubmit={add}
        noValidate
        className="mb-6 grid grid-cols-1 items-end gap-4 md:grid-cols-5"
      >
        <label className="flex h-10 items-center gap-2 text-[14px] md:col-span-5">
          <input
            type="checkbox"
            checked={unlimited}
            onChange={(e) => setUnlimited(e.target.checked)}
          />
          {t('master.pay.unlimited')}
        </label>
        {!unlimited && (
          <TextField
            label={t('master.co.maxDrivers')}
            inputMode="numeric"
            required
            className="num"
            error={tried && bad.drivers ? t('master.err.maxDrivers') : null}
            value={drivers}
            onChange={(e) => setDrivers(e.target.value.replace(/\D/g, '').slice(0, 5))}
          />
        )}
        <TextField
          label={t('master.pay.months')}
          inputMode="numeric"
          required
          className="num"
          error={tried && bad.months ? t('master.err.months') : null}
          value={months}
          onChange={(e) => setMonths(e.target.value.replace(/\D/g, '').slice(0, 2))}
        />
        <TextField
          label={t('master.pay.price')}
          inputMode="decimal"
          required
          className="num md:col-span-2"
          hint={t('master.pay.priceHint')}
          error={tried && bad.price ? t('master.err.price') : null}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <Button type="submit" icon="Add" disabled={create.isPending}>
          {t('master.pay.addPlan')}
        </Button>
      </form>
      {error && <Notice tone="error">{t(error)}</Notice>}
      {toggle.error && <Notice tone="error">{t(errorKey(toggle.error))}</Notice>}
      <QueryState query={plans} />
      <ul className="divide-y divide-line">
        {(plans.data ?? []).map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="num flex flex-wrap items-center gap-3 text-[14px]">
              <span className="font-semibold">
                {p.maxDrivers === null
                  ? t('bill.plan.unlimited')
                  : t('bill.plan.drivers', { n: p.maxDrivers })}
                {' · '}
                {p.months === 1 ? t('bill.plan.month') : t('bill.plan.months', { n: p.months })}
              </span>
              <span className="font-extrabold">{money(p.priceCents, tag)}</span>
              <span className="text-ink-3">{t('master.pay.sold', { n: p.payments })}</span>
              {!p.active && <Chip tone="muted">{t('master.pay.planOff')}</Chip>}
            </span>
            <Button
              small
              variant={p.active ? 'ghost' : 'secondary'}
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ id: p.id, active: !p.active })}
            >
              {p.active ? t('master.pay.disable') : t('master.pay.enable')}
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
