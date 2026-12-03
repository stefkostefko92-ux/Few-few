import type { LiveItem } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { timeOf } from '@/lib/format';
import { Chip, Panel } from '@/ui/Page';
import { COLORS } from './features';
import { GREY, driverName, driverState, type DriverState } from './live';

/**
 * Шофьорите в курс до картата (SPEC инв. 80): курс, камион, час на последната позиция и състояние. Натискане
 * премества картата към шофьора.
 */
const TONE: Record<DriverState, 'ok' | 'muted' | 'live' | 'danger'> = {
  fresh: 'ok',
  break: 'muted',
  waiting: 'live',
  stale: 'danger',
};

export function LiveDrivers({
  live,
  samplingSeconds,
  tripIds,
  now,
  onFocus,
}: {
  live: LiveItem[];
  samplingSeconds: number;
  tripIds: string[];
  now: number;
  onFocus: (at: [number, number]) => void;
}) {
  const { t, tag } = useI18n();

  const status = (item: LiveItem, state: DriverState): string => {
    const time = item.position ? timeOf(item.position.recordedAt, tag) : '';
    const key: Record<DriverState, MessageKey> = {
      fresh: 'map.live.at',
      stale: 'map.live.stale',
      waiting: 'map.live.waiting',
      break: 'map.live.break',
    };
    return t(key[state], { time });
  };

  return (
    <Panel className="p-5">
      <h2 className="font-bold">{t('map.live.title')}</h2>
      {live.length === 0 ? (
        <p className="mt-2 text-[14px] text-ink-3">{t('map.live.none')}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {live.map((item) => {
            const state = driverState(item, now, samplingSeconds);
            const index = tripIds.indexOf(item.tripId);
            const color = index >= 0 ? COLORS[index % COLORS.length]! : GREY;
            const where = item.position
              ? ([item.position.lng, item.position.lat] as [number, number])
              : null;
            const meta = [item.reference, item.plate].filter(Boolean).join(' · ');
            const body = (
              <>
                <span
                  aria-hidden
                  className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-[3px] bg-panel"
                  style={{ borderColor: color }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{driverName(item.driver)}</span>
                  {meta && <span className="block text-[13px] text-ink-3">{meta}</span>}
                  <span className="mt-1 block">
                    <Chip tone={TONE[state]}>{status(item, state)}</Chip>
                  </span>
                </span>
              </>
            );
            return (
              <li key={item.sessionId}>
                {where ? (
                  <button
                    type="button"
                    className="flex w-full items-start gap-3 rounded-xl px-2 py-2 text-left hover:bg-road focus-visible:bg-road"
                    aria-label={t('map.live.show', { name: driverName(item.driver) })}
                    onClick={() => onFocus(where)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-start gap-3 px-2 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-[12px] text-ink-3">{t('map.live.audit')}</p>
    </Panel>
  );
}
