import type { Plan } from '@/api/billing';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';

/** Плановете като радио карти; план под активните шофьори не се избира (SPEC инв. 66). */
export function PlanPicker({
  plans,
  drivers,
  value,
  onChange,
}: {
  plans: Plan[];
  drivers: number;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const { t, tag } = useI18n();
  return (
    <div
      role="radiogroup"
      aria-label={t('bill.plans')}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
    >
      {plans.map((p) => {
        const small = p.maxDrivers !== null && p.maxDrivers < drivers;
        const on = value === p.id;
        return (
          <label
            key={p.id}
            className={`relative flex cursor-pointer flex-col gap-1 rounded-2xl border p-4 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-sky-ink ${
              small
                ? 'cursor-not-allowed border-line opacity-60'
                : on
                  ? 'border-sky-ink bg-road'
                  : 'border-line-strong hover:border-ink-3'
            }`}
          >
            <input
              type="radio"
              name="plan"
              className="sr-only"
              value={p.id}
              checked={on}
              disabled={small}
              onChange={() => onChange(p.id)}
            />
            <span className="text-[14px] font-semibold text-ink-2">
              {p.maxDrivers === null
                ? t('bill.plan.unlimited')
                : t('bill.plan.drivers', { n: p.maxDrivers })}
              {' · '}
              {p.months === 1 ? t('bill.plan.month') : t('bill.plan.months', { n: p.months })}
            </span>
            <span className="num text-[26px] leading-tight font-extrabold tracking-tight">
              {money(p.priceCents, tag)}
            </span>
            <span className="num text-[13px] text-ink-3">
              {p.months > 1 &&
                `${t('bill.plan.perMonth', { price: money(Math.round(p.priceCents / p.months), tag) })} · `}
              {t('bill.plan.net')}
            </span>
            {small && (
              <span className="text-[13px] font-semibold text-danger">
                {t('bill.plan.tooSmall')}
              </span>
            )}
            {on && (
              <span
                aria-hidden
                className="absolute top-4 right-4 h-3 w-3 rounded-full bg-sky ring-4 ring-sky/25"
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
