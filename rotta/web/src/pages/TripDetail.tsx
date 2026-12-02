import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { useTripChecklist } from '@/api/checklist';
import { consignmentPdfUrl, consignmentsJsonUrl } from '@/api/documents';
import { TripCosts } from '@/costs/TripCosts';
import { useMoveTrip, useSendPod, useTrackingLink, useTrip } from '@/api/queries';
import type { Stop } from '@/api/schemas';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, money, timeOf } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Icon } from '@/ui/Icon';
import { Chip, Notice, PageHeader, Panel } from '@/ui/Page';
import { DelayNote } from '@/board/DelayNote';

const OUTCOMES = ['DONE', 'PARTIAL', 'REFUSED', 'ABSENT'];
const POD_ERRORS: Record<string, MessageKey> = {
  MAIL_OFF: 'pod.mailOff',
  NO_EMAIL: 'pod.noEmail',
  POD_PENDING: 'pod.pending',
};

/** POD по имейл до клиента: кога е тръгнал и „изпрати отново“ (SPEC инв. 56). */
function PodEmail({ stop, tripId, editable }: { stop: Stop; tripId: string; editable: boolean }) {
  const { t, tag } = useI18n();
  const send = useSendPod(tripId);
  const code = send.error instanceof ApiError ? send.error.code : null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
      {stop.podEmailedAt && (
        <span className="inline-flex items-center gap-1">
          <Icon name="MarkEmailRead" size={16} />
          {t('pod.sentAt', { time: timeOf(stop.podEmailedAt, tag) })}
        </span>
      )}
      {editable && stop.customerId && (
        <Button small icon="Send" disabled={send.isPending} onClick={() => send.mutate(stop.id)}>
          {stop.podEmailedAt ? t('pod.sendAgain') : t('pod.send')}
        </Button>
      )}
      {send.isSuccess && <span role="status">{t('pod.queued')}</span>}
      {send.isError && (
        <span role="alert" className="text-danger">
          {t(code && POD_ERRORS[code] ? POD_ERRORS[code] : 'error.generic')}
        </span>
      )}
    </div>
  );
}

function StopRow({ stop, tripId, editable }: { stop: Stop; tripId: string; editable: boolean }) {
  const { t, tag } = useI18n();
  const outcome =
    stop.outcomeCode && OUTCOMES.includes(stop.outcomeCode)
      ? (`outcome.${stop.outcomeCode}` as MessageKey)
      : null;
  const dot =
    stop.status === 'DONE'
      ? 'bg-sky border-sky'
      : stop.status === 'FAILED'
        ? 'bg-danger-soft border-danger'
        : 'bg-panel border-ink-3';
  return (
    <li className="relative grid grid-cols-[28px_1fr] gap-4 pb-6 last:pb-0">
      <span className="absolute top-7 bottom-0 left-[13px] border-l-2 border-dashed border-line-strong [li:last-child>&]:hidden" />
      <span
        className={`num relative z-10 mt-0.5 grid h-7 w-7 place-items-center rounded-full border-2 text-[12px] font-bold ${dot}`}
      >
        {stop.seq}
      </span>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">{stop.name}</h3>
          <Chip tone="muted">{t(`stop.kind.${stop.kind}`)}</Chip>
          <Chip tone={stop.status === 'DONE' ? 'ok' : stop.status === 'FAILED' ? 'danger' : 'sky'}>
            {t(`stop.status.${stop.status}`)}
          </Chip>
          {outcome && <span className="text-[14px] font-semibold">{t(outcome)}</span>}
        </div>
        <p className="text-[14px] text-ink-2">
          {stop.address}
          {stop.city ? `, ${stop.city}` : ''}
          {stop.province ? ` (${stop.province})` : ''}
        </p>
        <p className="num mt-1 flex flex-wrap gap-x-4 text-[13px] text-ink-2">
          {stop.requiredAt && <span>{t('stop.by', { time: timeOf(stop.requiredAt, tag) })}</span>}
          {stop.windowFrom && stop.windowTo && (
            <span>
              {t('stop.window', {
                from: timeOf(stop.windowFrom, tag),
                to: timeOf(stop.windowTo, tag),
              })}
            </span>
          )}
          {stop.completedAt && (
            <span>{t('stop.closedAt', { time: timeOf(stop.completedAt, tag) })}</span>
          )}
          {stop.legDistanceM != null && stop.legDurationS != null && (
            <span>
              {t('stop.leg', {
                km: (stop.legDistanceM / 1000).toLocaleString(tag, { maximumFractionDigits: 1 }),
                min: Math.round(stop.legDurationS / 60),
              })}
            </span>
          )}
          {stop.parcels.length > 0 && (
            <span>
              {t('stop.parcels', {
                scanned: stop.parcels.filter((p) => p.scannedAt).length,
                total: stop.parcels.length,
              })}
            </span>
          )}
          {stop.expectedCents !== null && (
            <span>{t('stop.cod', { amount: money(stop.expectedCents, tag) })}</span>
          )}
          {stop.collectedCents !== null && (
            <strong>{t('stop.collected', { amount: money(stop.collectedCents, tag) })}</strong>
          )}
        </p>
        {stop.status === 'PENDING' && stop.delayReason && stop.delayAt && stop.delayEtaAt && (
          <div className="mt-2">
            <DelayNote
              delay={{
                reason: stop.delayReason,
                note: stop.delayNote,
                at: stop.delayAt,
                etaAt: stop.delayEtaAt,
              }}
            />
          </div>
        )}
        {stop.outcomeNote && (
          <p className="mt-1 text-[14px] italic text-ink-2">„{stop.outcomeNote}“</p>
        )}
        {stop.attachments.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {stop.attachments.map((a) => (
              <a
                key={a.id}
                href={`/api/v1/attachments/${a.id}`}
                target="_blank"
                rel="noopener"
                className="block"
              >
                <img
                  src={`/api/v1/attachments/${a.id}`}
                  alt={a.kind === 'SIGNATURE' ? t('detail.signature') : t('detail.photos')}
                  loading="lazy"
                  width={96}
                  height={72}
                  className="h-18 w-24 rounded-xl border border-line bg-white object-cover"
                />
              </a>
            ))}
          </div>
        )}
        {(stop.status === 'DONE' || stop.kind === 'DELIVERY') && (
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
            {stop.status === 'DONE' && (
              <a
                href={`/api/v1/stops/${stop.id}/pod.pdf`}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1 text-[14px] font-semibold text-sky-ink hover:underline"
              >
                <Icon name="PictureAsPdf" size={16} />
                {t('stop.pod')}
              </a>
            )}
            {stop.kind === 'DELIVERY' && (
              <a
                href={consignmentPdfUrl(stop.id)}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center gap-1 text-[14px] font-semibold text-sky-ink hover:underline"
              >
                <Icon name="Description" size={16} />
                {t('detail.consignment')}
              </a>
            )}
          </div>
        )}
        {stop.status === 'DONE' && <PodEmail stop={stop} tripId={tripId} editable={editable} />}
      </div>
    </li>
  );
}

/** Един курс: спирките по ред, резултатите, снимките, POD и линкът за клиента. */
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

export function TripDetailPage() {
  const { t, tag } = useI18n();
  const me = useSession();
  const { id = '' } = useParams();
  const trip = useTrip(id);
  const link = useTrackingLink();
  const move = useMoveTrip();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const editable = can(me, 'DISPATCHER');

  if (trip.isError) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (!trip.data) return <p className="text-ink-3">{t('common.loading')}</p>;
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
              <StopRow key={s.id} stop={s} tripId={x.id} editable={editable} />
            ))}
          </ol>
        </Panel>
        <div className="flex flex-col gap-4">
          <ChecklistPanel tripId={x.id} />
          {can(me, 'MANAGER') && <TripCosts tripId={x.id} />}
          <Panel className="p-5">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
              <dt className="text-ink-3">{t('trips.col.status')}</dt>
              <dd>{t(`trip.status.${x.status}`)}</dd>
              <dt className="text-ink-3">{t('trips.col.driver')}</dt>
              <dd>{x.driver ? `${x.driver.firstName} ${x.driver.lastName}` : '—'}</dd>
              <dt className="text-ink-3">{t('editor.vehicle')}</dt>
              <dd className="num">{x.vehicle?.plate ?? '—'}</dd>
              <dt className="text-ink-3">{t('editor.trailer')}</dt>
              <dd className="num">{x.trailer?.plate ?? '—'}</dd>
              <dt className="text-ink-3">{t('trips.col.reference')}</dt>
              <dd>{x.reference ?? '—'}</dd>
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
                      void navigator.clipboard
                        ?.writeText(link.data.url)
                        .then(() => setCopied(true));
                    }}
                  >
                    {copied ? t('common.copied') : t('common.copy')}
                  </Button>
                </div>
              ) : (
                <Button icon="Link" onClick={() => link.mutate(x.id)} disabled={link.isPending}>
                  {t('detail.createLink')}
                </Button>
              )}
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
        onClose={() => setConfirming(false)}
        onConfirm={() =>
          move.mutate({ id: x.id, status: 'CANCELLED' }, { onSettled: () => setConfirming(false) })
        }
      />
    </>
  );
}
