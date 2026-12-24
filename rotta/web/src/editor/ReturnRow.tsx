import { Link } from 'react-router';
import { depotLine, type Depot } from '@/api/depot';
import type { Stop } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { Icon } from '@/ui/Icon';

/**
 * „Rientro in sede“ под спирките (SPEC инв. 89): адресът на базата и превключвател. Спирката я слага и мести
 * сървърът (винаги последна), затова тук няма полета — само „да“ или „не“. Без адрес на базата не се добавя;
 * затворена спирка не се маха.
 */
export function ReturnRow({
  depot,
  saved,
  tripClosed,
  on,
  onChange,
}: {
  /** `null` — адресът не се прочете; редът казва защо и не пита. */
  depot: Depot | null;
  /** Спирката на курса, ако вече я има. */
  saved: Stop | undefined;
  /** Приключен или отменен курс: нова Rientro не се добавя (сървърът връща TRIP_CLOSED). */
  tripClosed: boolean;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const { t } = useI18n();
  const closed = saved !== undefined && saved.status !== 'PENDING';
  const hasDepot = Boolean(depot?.address);
  const line = saved ? depotLine(saved) : depot ? depotLine(depot) : '';
  // Съществуващата спирка може да се махне и без адрес на базата; нова — само с него и само в отворен курс.
  const disabled = closed || (!saved && (tripClosed || !hasDepot));

  return (
    <section
      aria-label={t('stop.kind.RETURN')}
      className="mt-4 flex items-start gap-3 rounded-2xl border border-dashed border-line-strong bg-panel p-4"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-road text-ink-2">
        <Icon name="Flag" size={22} />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="font-bold">{t('stop.kind.RETURN')}</h3>
        {line && <p className="text-[14px] text-ink-2">{line}</p>}
        <label className="flex min-h-11 items-center gap-2 text-[14px] font-semibold">
          <input
            type="checkbox"
            className="h-5 w-5 accent-[var(--sky-ink)]"
            checked={on}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked)}
          />
          {t('editor.return.toggle')}
        </label>
        <p className="text-[13px] text-ink-3">
          {closed ? (
            t('editor.return.done')
          ) : tripClosed && !saved ? (
            t('editor.return.tripClosed')
          ) : !hasDepot && !saved ? (
            <>
              {depot ? t('editor.return.noDepot') : t('error.generic')}{' '}
              <Link to="/impostazioni" className="font-semibold text-sky-ink hover:underline">
                {t('editor.return.settings')}
              </Link>
            </>
          ) : (
            t('editor.return.last')
          )}
        </p>
      </div>
    </section>
  );
}
