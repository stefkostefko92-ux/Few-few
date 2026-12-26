import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { BoardStop } from '@/api/schemas';
import { useBoard } from '@/api/queries';
import { can, useSession } from '@/app/session';
import { Lane } from '@/board/Lane';
import { StopDialog } from '@/board/StopDialog';
import { sortTrips, summarize } from '@/board/route';
import { useI18n } from '@/i18n/I18n';
import { addDays, dayLabel, isIsoDate, todayIso } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { Button, IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Empty, Notice, Panel } from '@/ui/Page';

/** „Oggi“ — таблото на диспечера: всеки курс е лента, всяка спирка — възел по линията на маршрута. */
export function Board() {
  const { t, tag } = useI18n();
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const raw = params.get('d') ?? '';
  const date = isIsoDate(raw) ? raw : todayIso();
  const go = (d: string) => setParams(d === todayIso() ? {} : { d });
  const board = useBoard(date);
  const now = useNow();
  const [open, setOpen] = useState<{ stop: BoardStop; tripId: string } | null>(null);

  const trips = board.data ? sortTrips(board.data.trips) : [];
  const sum = summarize(trips, now);
  const title = dayLabel(date, tag);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-extrabold tracking-tight first-letter:uppercase">
            {title}
          </h1>
          {trips.length > 0 && (
            <p className="num mt-2 flex flex-wrap gap-x-6 gap-y-1 text-[15px] text-ink-2">
              <span>
                <strong className="text-ink">
                  {sum.closed}/{sum.total}
                </strong>{' '}
                {t('board.stopsDone')}
              </span>
              {sum.late > 0 && (
                <span className="text-danger">
                  <strong>{sum.late}</strong> {t('board.late')}
                </span>
              )}
              {sum.failed > 0 && (
                <span className="text-danger">
                  <strong>{sum.failed}</strong> {t('board.failed')}
                </span>
              )}
              {board.data?.live && (
                <span>
                  <strong className="text-amber">{sum.onRoad}</strong> {t('board.onRoad')}
                </span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <IconButton
            icon="ChevronLeft"
            label={t('date.prev')}
            onClick={() => go(addDays(date, -1))}
          />
          <Button
            small
            variant="ghost"
            onClick={() => go(todayIso())}
            disabled={date === todayIso()}
          >
            {t('date.today')}
          </Button>
          <IconButton
            icon="ChevronRight"
            label={t('date.next')}
            onClick={() => go(addDays(date, 1))}
          />
          {can(me, 'DISPATCHER') && (
            <Link
              to={`/viaggi/nuovo?d=${date}`}
              className="ml-3 inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold whitespace-nowrap text-on-sky"
            >
              <Icon name="Add" size={18} />
              {t('trips.new')}
            </Link>
          )}
        </div>
      </div>

      {board.isError && <Notice tone="error">{t('error.generic')}</Notice>}
      {board.isPending && <p className="text-ink-3">{t('common.loading')}</p>}
      {board.data && trips.length === 0 && (
        <Panel>
          <Empty icon="Route" text={t('board.empty')} />
        </Panel>
      )}
      {trips.length > 0 && (
        <Panel>
          <ul className="divide-y divide-line">
            {trips.map((trip) => (
              <Lane
                key={trip.id}
                trip={trip}
                now={now}
                onStop={(stop) => setOpen({ stop, tripId: trip.id })}
              />
            ))}
          </ul>
        </Panel>
      )}
      {board.data && !board.data.live && trips.length > 0 && (
        <p className="mt-3 text-[13px] text-ink-3">{t('board.liveHidden')}</p>
      )}
      <StopDialog
        stop={open?.stop ?? null}
        tripId={open?.tripId ?? null}
        now={now}
        onClose={() => setOpen(null)}
      />
    </>
  );
}
