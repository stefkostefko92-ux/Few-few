import { useState, type FormEvent } from 'react';
import { useCreatePlan, useMasterPlans, useTogglePlan } from '@/api/billing';
import { useI18n } from '@/i18n/I18n';
import { money, parseEuroToCents } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Chip, Notice, Panel } from '@/ui/Page';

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
  const [error, setError] = useState<string | null>(null);
  const cents = parseEuroToCents(price);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null);
    // From 1 € — like the CHECK in the database.
    if (!cents || cents < 100) return setError(t('error.validation'));
    try {
      await create.mutateAsync({
        maxDrivers: unlimited ? null : Number(drivers),
        months: Number(months),
        priceCents: cents,
      });
      setDrivers('');
      setPrice('');
    } catch {
      setError(t('error.validation'));
    }
  }

  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('master.pay.plans')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('master.pay.plansWhat')}</p>
      <form onSubmit={add} className="mb-6 grid grid-cols-1 items-end gap-4 md:grid-cols-5">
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
            value={drivers}
            onChange={(e) => setDrivers(e.target.value.replace(/\D/g, '').slice(0, 5))}
          />
        )}
        <TextField
          label={t('master.pay.months')}
          inputMode="numeric"
          required
          className="num"
          value={months}
          onChange={(e) => setMonths(e.target.value.replace(/\D/g, '').slice(0, 2))}
        />
        <TextField
          label={t('master.pay.price')}
          inputMode="decimal"
          required
          className="num md:col-span-2"
          placeholder="990,00"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <Button type="submit" icon="Add" disabled={create.isPending}>
          {t('master.pay.addPlan')}
        </Button>
      </form>
      {error && <Notice tone="error">{error}</Notice>}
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
