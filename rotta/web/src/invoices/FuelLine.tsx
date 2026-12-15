import { FUEL_CLASSES, type Fuel, type FuelClass } from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { percent, periodParts } from '@/lib/fuel';
import { SelectField } from '@/ui/Field';
import type { LineDraft } from './draft-model';

/** Какво казва делът на горивото за реда (SPEC инв. 90); `null`, когато няма какво да се каже. */
export function useFuelText(): (f: Fuel) => string | null {
  const { t, tag } = useI18n();
  return (f) => {
    const p = periodParts(f.period);
    const period = p ? t('fuel.period', p) : '—';
    const cls = f.fuelClass ?? '—';
    switch (f.status) {
      case 'NOT_REQUIRED':
        return null;
      case 'OK':
        return t('invoice.fuel.OK', {
          amount: money(f.quotaCents ?? 0, tag),
          pct: percent(f.bp ?? 0, tag),
          cls,
          period,
        });
      default:
        return t(`invoice.fuel.${f.status}`, { cls, period });
    }
  };
}

/**
 * Под реда с курс: класът на MIT и какво е сметнал сървърът при последния запис. Смяната на класа чака записа —
 * делът го смята само сървърът, по договора и стойностите на MIT.
 */
export function FuelLine({
  line,
  onClass,
}: {
  line: LineDraft;
  onClass: (c: FuelClass | null) => void;
}) {
  const { t } = useI18n();
  const text = useFuelText();
  if (!line.tripId || line.fuel?.status === 'NOT_REQUIRED') return null;
  const note = line.fuel ? text(line.fuel) : t('invoice.fuel.recalc');
  const pending = line.fuel !== null && line.fuel.status !== 'OK';
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-road px-4 py-3 md:col-span-5 md:flex-row md:items-end md:gap-4">
      <div className="md:w-60">
        <SelectField
          label={t('invoice.fuel.class')}
          value={line.fuelClass ?? ''}
          onChange={(e) => onClass((e.target.value || null) as FuelClass | null)}
        >
          <option value="">{t('invoice.fuel.classNone')}</option>
          {FUEL_CLASSES.map((c) => (
            <option key={c} value={c}>
              {t('fuel.class', { cls: c })}
            </option>
          ))}
        </SelectField>
      </div>
      {note && (
        <p
          role="status"
          className={`min-w-0 flex-1 text-[13px] md:pb-2.5 ${pending ? 'font-semibold text-amber' : 'text-ink-2'}`}
        >
          {note}
        </p>
      )}
    </div>
  );
}
