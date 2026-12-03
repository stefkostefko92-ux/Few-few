import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import type { TripRow } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { clockOf, nowMinute, todayIso } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { blockOf, lanesOf, type Block } from './timeline';
import { TRIP_TYPE } from './usePlanner';

export const HOUR_PX = 56;
const LANE_PX = 46;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const STATUS_BAR: Record<TripRow['status'], string> = {
  PLANNED: 'bg-line-strong',
  IN_PROGRESS: 'bg-amber',
  COMPLETED: 'bg-sky',
  CANCELLED: 'bg-danger',
};
const GRID = `repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px ${HOUR_PX}px)`;

export interface PlanRow {
  /** `null` — „Da assegnare“. */
  driverId: string | null;
  name: string;
}

const keyOf = (driverId: string | null) => driverId ?? 'none';
// Имената стоят закрепени винаги; „Senza ora“ — само на широк екран, на телефона би изяла лентата.
const NAME_COL = 'sticky left-0 z-20 w-28 shrink-0 bg-panel sm:w-44';
const NOTIME_COL = 'w-24 shrink-0 border-l border-line sm:w-28 lg:sticky lg:left-44 lg:z-20';

/** „7/2026“ или „7/2026 +2“ — когато курсът няма камион и референция. */
function commesseOf(x: TripRow): string | null {
  const [first, ...rest] = x.commesse ?? [];
  if (!first) return null;
  return `${first.number}/${first.year}${rest.length ? ` +${rest.length}` : ''}`;
}

/** Превърта така, че часът `hour` да е първият видим вдясно от закрепените колони. */
function scrollToHour(scroller: HTMLElement, hour: number): void {
  const content = scroller.firstElementChild;
  const cell = scroller.querySelector<HTMLElement>(`[data-hour="${hour}"]`);
  if (!content || !cell) return;
  const pinned = [...scroller.querySelectorAll<HTMLElement>('[data-pin]')]
    .filter((x) => getComputedStyle(x).position === 'sticky')
    .reduce((sum, x) => sum + x.offsetWidth, 0);
  const x = cell.getBoundingClientRect().left - content.getBoundingClientRect().left;
  scroller.scrollLeft = Math.max(0, x - pinned);
}

/** Часът под показалеца в лентата на шофьора (0–23); без координати — null (не се гадае). */
function hourAt(e: DragEvent<HTMLElement>): number | null {
  if (!Number.isFinite(e.clientX)) return null;
  const left = e.currentTarget.getBoundingClientRect().left;
  return Math.min(23, Math.max(0, Math.floor((e.clientX - left) / HOUR_PX)));
}

/**
 * Денят по часове (SPEC инв. 85): ред на шофьор, курсовете са ленти от началото до сметнатия край; без час — в
 * колоната „Senza ora“. Пуснатото върху лентата отива на часа под показалеца.
 */
export function Timeline({
  day,
  rows,
  trips,
  editable,
  onDrop,
}: {
  day: string;
  rows: readonly PlanRow[];
  trips: readonly TripRow[];
  editable: boolean;
  onDrop: (driverId: string | null, startMinute: number | null, e: DragEvent) => void;
}) {
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null);
  const [now, setNow] = useState(nowMinute);
  const today = day === todayIso();

  useEffect(() => {
    const id = setInterval(() => setNow(nowMinute()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Денят се отваря на работните часове: днес — малко преди сега, иначе от 06:00.
  useEffect(() => {
    const el = scroller.current;
    if (el) scrollToHour(el, today ? Math.max(0, Math.floor(nowMinute() / 60) - 2) : 6);
  }, [day, today]);

  const allow = (key: string) => (e: DragEvent<HTMLElement>) => {
    if (!editable) return;
    e.preventDefault();
    setOver(key);
  };
  /** `undefined` от `minuteOf` — мястото е неизвестно и пуснатото се пренебрегва. */
  const drop =
    (driverId: string | null, minuteOf: (e: DragEvent<HTMLElement>) => number | null | undefined) =>
    (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setOver(null);
      const minute = minuteOf(e);
      if (editable && minute !== undefined) onDrop(driverId, minute, e);
    };

  const nameOf = (x: TripRow) => x.vehicle?.plate ?? x.reference ?? commesseOf(x) ?? '—';
  const stops = (x: TripRow) => t('plan.stops', { n: x._count.stops });
  const drag = (x: TripRow) => ({
    draggable: editable && x.status === 'PLANNED',
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(TRIP_TYPE, x.id);
      e.dataTransfer.effectAllowed = 'move';
    },
  });

  return (
    <div
      ref={scroller}
      className="overflow-x-auto rounded-3xl border border-line bg-panel shadow-panel"
    >
      <div className="w-max text-[13px]">
        <div className="flex border-b border-line text-ink-3">
          <div data-pin className={`${NAME_COL} px-3 py-2 font-semibold sm:px-4`}>
            {t('plan.driver')}
          </div>
          <div data-pin className={`${NOTIME_COL} bg-panel px-2 py-2 font-semibold`}>
            {t('plan.noTime')}
          </div>
          {HOURS.map((h) => (
            <div
              key={h}
              data-hour={h}
              className="num shrink-0 border-l border-line px-1.5 py-2 font-semibold"
              style={{ width: HOUR_PX }}
            >
              {String(h).padStart(2, '0')}
            </div>
          ))}
        </div>
        {rows.map((r) => {
          const key = keyOf(r.driverId);
          const mine = trips.filter((x) => (x.driverId ?? null) === r.driverId);
          const timed = mine.flatMap((x) => {
            const block = blockOf(x);
            return block ? [{ id: x.id, trip: x, block }] : [];
          });
          const { lane, count } = lanesOf(timed);
          const height = Math.max(1, count) * LANE_PX + 8;
          const tail = over?.startsWith(`${key}:`) ? over.slice(key.length + 1) : '';
          const slot = /^\d+$/.test(tail) ? Number(tail) : null;
          return (
            <div key={key} className="flex border-b border-line last:border-0">
              <div
                className={`${NAME_COL} flex items-start justify-between gap-1 px-3 py-2 sm:px-4`}
              >
                <span className="min-w-0 font-semibold">{r.name}</span>
                {editable && (
                  <Link
                    to={`/viaggi/nuovo?d=${day}${r.driverId ? `&driver=${r.driverId}` : ''}`}
                    aria-label={t('plan.newFor', { name: r.name })}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-road hover:text-ink"
                  >
                    <Icon name="Add" size={18} />
                  </Link>
                )}
              </div>
              <div
                data-notime={key}
                onDragOver={allow(`${key}:x`)}
                onDragLeave={() => setOver(null)}
                onDrop={drop(r.driverId, () => null)}
                className={`${NOTIME_COL} flex flex-col gap-1 p-1.5 ${over === `${key}:x` ? 'bg-road' : 'bg-panel'}`}
              >
                {mine
                  .filter((x) => blockOf(x) === null)
                  .map((x) => (
                    <Link
                      key={x.id}
                      to={`/viaggi/${x.id}`}
                      {...drag(x)}
                      aria-label={t('plan.tripNoTime', { name: nameOf(x), stops: stops(x) })}
                      className="flex overflow-hidden rounded-lg border border-line bg-panel-2 hover:border-ink-3"
                    >
                      <span className={`w-1 shrink-0 ${STATUS_BAR[x.status]}`} />
                      <span className="num truncate px-1.5 py-1 font-semibold">{nameOf(x)}</span>
                    </Link>
                  ))}
              </div>
              <div
                data-lane={key}
                onDragOver={(e) => allow(`${key}:${hourAt(e) ?? ''}`)(e)}
                onDragLeave={() => setOver(null)}
                onDrop={drop(r.driverId, (e) => {
                  const h = hourAt(e);
                  return h === null ? undefined : h * 60;
                })}
                className="relative shrink-0 border-l border-line"
                style={{ width: 24 * HOUR_PX, height, backgroundImage: GRID }}
              >
                {slot !== null && (
                  <div
                    aria-hidden
                    className="absolute inset-y-0 bg-road"
                    style={{ left: slot * HOUR_PX, width: HOUR_PX }}
                  />
                )}
                {today && (
                  <div
                    aria-hidden
                    title={t('plan.now')}
                    className="absolute inset-y-0 z-10 w-0.5 bg-amber"
                    style={{ left: (now / 60) * HOUR_PX }}
                  />
                )}
                {timed.map(({ trip: x, block }) => (
                  <TripBlock
                    key={x.id}
                    trip={x}
                    block={block}
                    top={(lane.get(x.id) ?? 0) * LANE_PX + 4}
                    label={`${t('plan.tripLabel', {
                      name: nameOf(x),
                      from: clockOf(block.start),
                      to: clockOf(block.end),
                      stops: stops(x),
                    })}${block.clipped ? `, ${t('plan.nextDay')}` : ''}`}
                    name={nameOf(x)}
                    drag={drag(x)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TripBlock({
  trip,
  block,
  top,
  label,
  name,
  drag,
}: {
  trip: TripRow;
  block: Block;
  top: number;
  label: string;
  name: string;
  drag: { draggable: boolean; onDragStart: (e: DragEvent) => void };
}) {
  return (
    <Link
      to={`/viaggi/${trip.id}`}
      {...drag}
      aria-label={label}
      title={label}
      className={`absolute z-10 flex overflow-hidden rounded-xl border border-line bg-panel-2 shadow-sm hover:border-ink-3 ${
        trip.status === 'CANCELLED' ? 'opacity-60' : ''
      } ${drag.draggable ? 'cursor-grab' : ''}`}
      style={{
        left: (block.start / 60) * HOUR_PX,
        width: Math.max(((block.end - block.start) / 60) * HOUR_PX - 3, 24),
        top,
        height: LANE_PX - 6,
      }}
    >
      <span className={`w-1 shrink-0 ${STATUS_BAR[trip.status]}`} />
      <span className="min-w-0 px-2 py-1 leading-tight">
        <span className="num block truncate font-semibold">{name}</span>
        <span className="num block truncate text-[12px] text-ink-3">
          {clockOf(block.start)}–{clockOf(block.end)}
          {block.clipped ? ' →' : ''}
        </span>
      </span>
    </Link>
  );
}
