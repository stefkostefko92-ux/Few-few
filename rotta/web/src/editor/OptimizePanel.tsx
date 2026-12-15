import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { isOptimizeError, useOptimizeTrip, type OrderCost } from '@/api/trip-optimize';
import { useI18n, type Translate } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Notice, Panel } from '@/ui/Page';
import type { StopDraft } from './model';

const km = (c: OrderCost, tag: string) =>
  `${(c.distanceM / 1000).toLocaleString(tag, { maximumFractionDigits: 1 })} km`;

function duration(c: OrderCost, t: Translate): string {
  const min = Math.round(c.durationS / 60);
  const h = Math.floor(min / 60);
  return h ? t('opt.duration', { h, m: min % 60 }) : t('opt.minutes', { m: min });
}

const late = (c: OrderCost, t: Translate) =>
  c.lateStops ? t('opt.lateValue', { n: c.lateStops, min: Math.ceil(c.lateS / 60) }) : '0';

/**
 * „Ottimizza l’ordine“ в редактора на запазен курс (SPEC инв. 99): сървърът предлага ред по записаните адреси,
 * „Applica l’ordine“ само пренарежда черновата, а редът се сменя с обичайния запис на курса.
 */
export function OptimizePanel({
  tripId,
  stops,
  onApply,
}: {
  tripId: string;
  stops: readonly StopDraft[];
  onApply: (order: string[]) => void;
}) {
  const { t, tag } = useI18n();
  const opt = useOptimizeTrip(tripId);
  const [applied, setApplied] = useState<string | null>(null);
  const ids = stops.map((s) => s.id ?? '');
  const key = JSON.stringify(ids);
  const blocked = stops.some((s) => !s.id)
    ? t('opt.unsaved')
    : stops.filter((s) => !s.locked).length < 2
      ? t('opt.few')
      : null;
  // Резултатът е само за реда, който е сметнат: преместена спирка в черновата го скрива.
  const fresh = opt.variables !== undefined && JSON.stringify(opt.variables.order) === key;
  const p = fresh ? opt.data : undefined;
  const error =
    fresh && opt.error
      ? opt.error instanceof ApiError && isOptimizeError(opt.error.code)
        ? t(`opt.err.${opt.error.code}`)
        : t(errorKey(opt.error))
      : null;

  const run = () => {
    setApplied(null);
    opt.mutate({ order: ids });
  };
  const apply = (order: string[]) => {
    setApplied(JSON.stringify(order));
    onApply(order);
  };

  return (
    <Panel className="mb-4 p-5">
      <h3 className="text-lg font-bold">{t('opt.title')}</h3>
      <p className="mb-3 text-[14px] text-ink-3">{t('opt.hint')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button icon="Route" disabled={blocked !== null || opt.isPending} onClick={run}>
          {t('opt.run')}
        </Button>
        {blocked && <p className="text-[14px] text-ink-3">{blocked}</p>}
      </div>
      <div className="mt-3 flex flex-col gap-2" aria-live="polite">
        {applied === key && <Notice tone="ok">{t('opt.applied')}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}
        {p && !p.changed && <Notice>{t('opt.same')}</Notice>}
        {p?.before && p.after && (
          <table className="w-fit text-[14px]">
            <thead>
              <tr>
                <td />
                <th scope="col" className="px-3 text-right font-semibold">
                  {t('opt.now')}
                </th>
                <th scope="col" className="px-3 text-right font-semibold">
                  {t('opt.proposed')}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row" className="pr-3 text-left font-normal">
                  {t('opt.km')}
                </th>
                <td className="num px-3 text-right">{km(p.before, tag)}</td>
                <td className="num px-3 text-right">{km(p.after, tag)}</td>
              </tr>
              <tr>
                <th scope="row" className="pr-3 text-left font-normal">
                  {t('opt.time')}
                </th>
                <td className="num px-3 text-right">{duration(p.before, t)}</td>
                <td className="num px-3 text-right">{duration(p.after, t)}</td>
              </tr>
              {p.windows && (
                <tr>
                  <th scope="row" className="pr-3 text-left font-normal">
                    {t('opt.late')}
                  </th>
                  <td className="num px-3 text-right">{late(p.before, t)}</td>
                  <td className="num px-3 text-right">{late(p.after, t)}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
        {p && (
          <p className="text-[13px] text-ink-3">
            {t('opt.route', { from: t(`opt.from.${p.start}`), to: t(`opt.to.${p.end}`) })}
          </p>
        )}
        {p && !p.windows && <p className="text-[13px] text-ink-3">{t('opt.noWindows')}</p>}
        {p?.precedenceFixed && <p className="text-[13px] text-ink-3">{t('opt.fixed')}</p>}
        {p?.changed && (
          <div>
            <Button variant="primary" icon="Check" onClick={() => apply(p.order)}>
              {t('opt.apply')}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
