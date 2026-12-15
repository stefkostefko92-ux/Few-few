import { useState } from 'react';
import { Link } from 'react-router';
import { useIdParam } from '@/app/params';
import { useTripChecklist } from '@/api/checklist';
import { consignmentsJsonUrl } from '@/api/documents';
import { TripCosts } from '@/costs/TripCosts';
import { errorKey } from '@/api/errors';
import { useTrackingLink, useTrip } from '@/api/queries';
import { useMoveTrip } from '@/api/trip-save';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { clockOf, dayLabel, timeOf } from '@/lib/format';
import { TripTrack } from '@/map/TripTrack';
import type { TrackStop } from '@/map/TrackMap';
import { AdrPanel } from '@/trip/AdrPanel';
import { StopRow } from '@/trip/StopRow';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Icon } from '@/ui/Icon';
import { Notice, PageHeader, Panel } from '@/ui/Page';
import { commessaCode } from '@/editor/model';

/** Чеклистът преди тръгване на този курс (SPEC инв. 58): отговорите, „не“-тата отгоре. */
function ChecklistPanel({ tripId }: { tripId: string }) {
  const { t, tag } = useI18n();
  const run = useTripChecklist(tripId);
  if (!run.data) return null;
  const answers = [...run.data.answers].sort((a, b) => Number(a.ok) - Number(b.ok));
  return (
    <Panel className="p-5">
      <h2 className="font-bold">{t('checklist.title')}</h2>
      <p className="num mb-3 text-[13px] text-ink-2">
        {t('checklist.submittedAt', { time: timeOf(run.data.submittedAt, tag) })}
      </p>
      <ul className="flex flex-col gap-2 text-[14px]">
        {answers.map((a) => (
          <li key={a.text} className="flex gap-2">
            <Icon
              name={a.ok ? 'CheckCircle' : 'Report'}
              size={18}
              className={a.ok ? 'text-ok' : 'text-danger'}
            />
            <span>
              <span className={a.ok ? '' : 'font-semibold'}>{a.text}</span>
              {a.critical && !a.ok && (
                <span className="ml-2 text-danger">{t('checklist.critical')}</span>
              )}
              {a.note && <span className="block italic text-ink-2">„{a.note}“</span>}
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Един курс: спирките по ред, резултатите, снимките, POD и линкът за клиента и пътят по GPS. */
export function TripDetailPage() {
  const { t, tag } = useI18n();
  const me = useSession();
  const { id: param, invalid } = useIdParam('id');
  const id = param ?? '';
  const trip = useTrip(id, param !== null);
  const link = useTrackingLink();
  const move = useMoveTrip();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const editable = can(me, 'DISPATCHER');

  if (invalid) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (trip.isError) return <Notice tone="error">{t(errorKey(trip.error))}</Notice>;
  if (!trip.data) {
    return (
      <p role="status" className="text-ink-3">
        {t('common.loading')}
      </p>
    );
  }
  const x = trip.data;
  const title = t('detail.title', { date: dayLabel(x.date.slice(0, 10), tag) });

  return (
    <>
      <PageHeader title={title}>
        {editable && x.status !== 'CANCELLED' && x.status !== 'COMPLETED' && (
          <Button variant="danger" icon="Block" onClick={() => setConfirming(true)}>
            {t('detail.cancelTrip')}
          </Button>
        )}
        {editable && (
          <Link
            to={`/viaggi/${x.id}/modifica`}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold text-on-sky"
          >
            <Icon name="Edit" size={18} />
            {t('detail.edit')}
          </Link>
        )}
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <Panel className="p-6">
          <ol>
            {x.stops.map((s) => (
              <StopRow
                key={s.id}
                stop={s}
                tripId={x.id}
                editable={editable}
                hasDriver={x.driverId !== null}
                readReceipts={me.company?.readReceipts === true}
              />
            ))}
          </ol>
        </Panel>
        <div className="flex flex-col gap-4">
          {x.adr && (
            <AdrPanel
              tripId={x.id}
              adr={x.adr}
              editable={editable}
              closed={x.status === 'COMPLETED' || x.status === 'CANCELLED'}
            />
          )}
          <ChecklistPanel tripId={x.id} />
          {me.tracking?.route && (
            <TripTrack
              tripId={x.id}
              purposes={me.tracking.purposes}
              stops={x.stops.flatMap((s): TrackStop[] =>
                s.lat != null && s.lng != null
                  ? [{ seq: s.seq, status: s.status, lat: s.lat, lng: s.lng }]
                  : [],
              )}
            />
          )}
          {can(me, 'MANAGER') && <TripCosts tripId={x.id} />}
          <Panel className="p-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
              <dt className="text-ink-3">{t('trips.col.status')}</dt>
              <dd>{t(`trip.status.${x.status}`)}</dd>
              {x.startMinute != null && (
                <>
                  <dt className="text-ink-3">{t('trip.start')}</dt>
                  <dd className="num">{clockOf(x.startMinute)}</dd>
                </>
              )}
              <dt className="text-ink-3">{t('trips.col.driver')}</dt>
              <dd>{x.driver ? `${x.driver.firstName} ${x.driver.lastName}` : '—'}</dd>
              <dt className="text-ink-3">{t('editor.vehicle')}</dt>
              <dd className="num">{x.vehicle?.plate ?? '—'}</dd>
              <dt className="text-ink-3">{t('editor.trailer')}</dt>
              <dd className="num">{x.trailer?.plate ?? '—'}</dd>
              <dt className="text-ink-3">{t('trips.col.reference')}</dt>
              <dd>{x.reference ?? '—'}</dd>
              {x.commesse && x.commesse.length > 0 && (
                <>
                  <dt className="text-ink-3">{t('cm.section')}</dt>
                  <dd className="flex flex-wrap gap-x-3">
                    {x.commesse.map((c) => (
                      <Link
                        key={c.id}
                        to={`/commesse/${c.id}`}
                        className="num font-semibold text-sky-ink hover:underline"
                      >
                        {commessaCode(c)}
                      </Link>
                    ))}
                  </dd>
                </>
              )}
            </dl>
            {x.notes && <p className="mt-3 rounded-xl bg-road p-3 text-[14px]">{x.notes}</p>}
          </Panel>
          {x.stops.some((s) => s.kind === 'DELIVERY') && (
            <Panel className="p-5">
              <h2 className="font-bold">{t('detail.documents')}</h2>
              <p className="mt-1 mb-3 text-[13px] text-ink-2">{t('detail.documentsLead')}</p>
              <a
                href={consignmentsJsonUrl(x.id)}
                className="inline-flex items-center gap-1 text-[14px] font-semibold text-sky-ink hover:underline"
              >
                <Icon name="Download" size={16} />
                {t('detail.eftiJson')}
              </a>
              <p className="mt-2 text-[12px] text-ink-3">{t('detail.eftiNote')}</p>
            </Panel>
          )}
          {editable && (
            <Panel className="p-5">
              <h2 className="font-bold">{t('detail.trackingLink')}</h2>
              <p className="mt-1 mb-3 text-[13px] text-ink-2">{t('detail.trackingLinkLead')}</p>
              {link.data ? (
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={link.data.url}
                    aria-label={t('detail.trackingLink')}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-panel-2 px-2 text-[13px]"
                  />
                  <Button
                    small
                    icon="ContentCopy"
                    onClick={() => {
                      // Without clipboard access (plain HTTP, refused permission) the field stays selectable.
                      const done = navigator.clipboard?.writeText(link.data.url);
                      if (!done) return setCopied('failed');
                      void done.then(
                        () => setCopied('ok'),
                        () => setCopied('failed'),
                      );
                    }}
                  >
                    {copied === 'ok' ? t('common.copied') : t('common.copy')}
                  </Button>
                </div>
              ) : (
                <Button icon="Link" onClick={() => link.mutate(x.id)} disabled={link.isPending}>
                  {t('detail.createLink')}
                </Button>
              )}
              {copied === 'failed' && (
                <p role="status" className="mt-2 text-[13px] text-ink-2">
                  {t('common.copyFailed')}
                </p>
              )}
              {link.error && <Notice tone="error">{t(errorKey(link.error))}</Notice>}
            </Panel>
          )}
        </div>
      </div>
      <Confirm
        open={confirming}
        title={t('detail.cancelTrip')}
        text={t('detail.cancelConfirm')}
        action={t('detail.cancelTrip')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={move.isPending}
        error={move.error ? t(errorKey(move.error)) : null}
        onClose={() => {
          setConfirming(false);
          move.reset();
        }}
        onConfirm={() =>
          move.mutate({ id: x.id, status: 'CANCELLED' }, { onSuccess: () => setConfirming(false) })
        }
      />
    </>
  );
}
