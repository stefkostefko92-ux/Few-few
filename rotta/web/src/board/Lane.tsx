import { Link } from 'react-router';
import type { BoardStop, BoardTrip } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { timeOf } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { nodeStates, segments, type NodeState, type Segment } from './route';

const NODE: Record<NodeState, string> = {
  done: 'bg-sky border-sky text-on-sky',
  failed: 'bg-danger-soft border-danger text-danger',
  next: 'bg-amber border-amber text-panel pulse',
  late: 'bg-panel border-danger text-danger',
  pending: 'bg-panel border-ink-3 text-ink-3',
};

const SEG: Record<Segment, string> = {
  done: 'border-t-[3px] border-sky',
  active: 'border-t-[3px] border-amber',
  planned: 'border-t-2 border-dashed border-line-strong',
};

/** Чеклистът преди тръгване: проблемите личат отдалеч (SPEC инв. 58). */
function ChecklistChip({ trip }: { trip: BoardTrip }) {
  const { t } = useI18n();
  if (!trip.checklist) return null;
  return trip.checklist.issues > 0 ? (
    <Chip tone="danger">
      <Icon name="Report" size={14} />
      {t('checklist.issues', { n: trip.checklist.issues })}
    </Chip>
  ) : (
    <Chip tone="ok">
      <Icon name="Check" size={14} />
      {t('checklist.ok')}
    </Chip>
  );
}

function TripState({ trip }: { trip: BoardTrip }) {
  const { t } = useI18n();
  if (trip.session?.startedAt) {
    return trip.session.onBreak ? (
      <Chip tone="muted">
        <Icon name="Pause" size={14} />
        {t('trip.onBreak')}
      </Chip>
    ) : (
      <Chip tone="live">
        <span className="h-1.5 w-1.5 rounded-full bg-amber" />
        {t('trip.onRoad')}
      </Chip>
    );
  }
  const tone =
    trip.status === 'COMPLETED' ? 'ok' : trip.status === 'CANCELLED' ? 'danger' : 'muted';
  return <Chip tone={tone}>{t(`trip.status.${trip.status}`)}</Chip>;
}

/** Един курс: кой, с какво, и маршрутът като линия със спирките по нея. */
export function Lane({
  trip,
  now,
  onStop,
}: {
  trip: BoardTrip;
  now: number;
  onStop: (s: BoardStop) => void;
}) {
  const { t, tag } = useI18n();
  const states = nodeStates(trip, now);
  const segs = segments(states);
  const driver = trip.driver
    ? `${trip.driver.firstName} ${trip.driver.lastName}`
    : t('board.noDriver');
  return (
    <li
      className={`flex flex-col gap-4 px-5 py-4 md:flex-row md:items-center ${trip.status === 'CANCELLED' ? 'opacity-60' : ''}`}
    >
      <div className="w-full shrink-0 md:w-60">
        <span className="flex items-center gap-2">
          <Link to={`/viaggi/${trip.id}`} className="font-bold hover:underline">
            {driver}
          </Link>
          {trip.driver && (
            <Link
              to={`/messaggi/${trip.driver.id}`}
              aria-label={t('chat.open')}
              title={t('chat.open')}
              className="grid h-7 w-7 place-items-center rounded-full text-ink-3 hover:bg-road hover:text-ink"
            >
              <Icon name="Forum" size={16} />
            </Link>
          )}
        </span>
        <div className="num mt-0.5 text-[13px] text-ink-2">
          {trip.vehicle?.plate ?? t('board.noVehicle')}
          {trip.reference ? ` — ${trip.reference}` : ''}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <TripState trip={trip} />
          <ChecklistChip trip={trip} />
        </div>
      </div>
      <ol className="flex min-w-0 flex-1 overflow-x-auto pb-1">
        {trip.stops.map((s, i) => {
          const state = states[i]!;
          // Сигналът на шофьора има предимство; иначе ETA от позициите (инв. 107), ако е включено.
          const eta = s.delay
            ? t('delay.eta', { time: timeOf(s.delay.etaAt, tag) })
            : s.eta && s.status === 'PENDING'
              ? t('eta.board', { time: timeOf(s.eta, tag) })
              : null;
          const label = `${s.seq}. ${s.name} — ${t(`stop.status.${s.status}`)}${state === 'late' ? `, ${t('stop.late')}` : ''}${eta ? `, ${eta}` : ''}`;
          const when = s.completedAt
            ? timeOf(s.completedAt, tag)
            : s.delay
              ? `~${timeOf(s.delay.etaAt, tag)}`
              : s.eta && s.status === 'PENDING'
                ? `~${timeOf(s.eta, tag)}`
                : timeOf(s.requiredAt ?? s.windowFrom, tag);
          return (
            <li key={s.id} className="relative flex min-w-[84px] flex-1 flex-col items-center">
              <div className="absolute top-[13px] right-1/2 left-0">
                {i > 0 && <div className={SEG[segs[i - 1]!]} />}
              </div>
              <div className="absolute top-[13px] right-0 left-1/2">
                {i < segs.length && <div className={SEG[segs[i]!]} />}
              </div>
              <button
                type="button"
                onClick={() => onStop(s)}
                aria-label={label}
                title={label}
                className={`relative z-10 grid h-7 w-7 place-items-center rounded-full border-2 ${NODE[state]}`}
              >
                {state === 'done' ? (
                  <Icon name="Check" size={16} />
                ) : state === 'failed' || state === 'late' ? (
                  <Icon name="Error" size={16} />
                ) : (
                  <span className="num text-[11px] font-bold">{s.seq}</span>
                )}
              </button>
              <span
                className={`num mt-1 text-[12px] font-semibold ${state === 'late' ? 'text-danger' : 'text-ink-2'}`}
              >
                {when || '—'}
              </span>
              <span className="max-w-[92px] truncate text-[12px] text-ink-3">
                {s.city ?? s.name}
              </span>
            </li>
          );
        })}
      </ol>
    </li>
  );
}
