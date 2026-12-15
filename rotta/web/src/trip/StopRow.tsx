import { ApiError } from '@/api/client';
import { consignmentPdfUrl } from '@/api/documents';
import { useSendPod } from '@/api/queries';
import type { Stop } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, timeOf } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { DelayNote } from '@/board/DelayNote';
import { commessaCode } from '@/editor/model';
import { needsOf } from '@/editor/needs';
import { readStateOf, type ReadState } from './read';
import { StopPallets } from './StopPallets';

/** Спирката в детайла на курса: адрес, часове, резултат, доказателства, POD и товарителница. */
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

/** „Letta“ — видял ли е шофьорът последната версия на спирката (SPEC инв. 86); часът не се пази. */
function ReadChip({ state }: { state: NonNullable<ReadState> }) {
  const { t } = useI18n();
  if (state === 'unread') return <Chip tone="muted">{t('stop.unread')}</Chip>;
  return state === 'read' ? (
    <Chip tone="ok">{t('stop.read')}</Chip>
  ) : (
    <Chip tone="live">{t('stop.readOld')}</Chip>
  );
}

export function StopRow({
  stop,
  tripId,
  editable,
  hasDriver,
  readReceipts,
}: {
  stop: Stop;
  tripId: string;
  editable: boolean;
  hasDriver: boolean;
  /** Включена ли е „Letta“ на фирмата (`/me`). */
  readReceipts: boolean;
}) {
  const { t, tag } = useI18n();
  const read = readStateOf(stop, hasDriver, readReceipts);
  // „Rientro in sede“ (инв. 89): без POD, товарителница и имейл до клиент — там няма стока.
  const cargo = stop.kind !== 'RETURN';
  const needs = needsOf(stop.needs ?? []);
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
          {stop.commessa && (
            <Chip tone="sky">{t('cm.badge', { code: commessaCode(stop.commessa) })}</Chip>
          )}
          <Chip tone={stop.status === 'DONE' ? 'ok' : stop.status === 'FAILED' ? 'danger' : 'sky'}>
            {t(`stop.status.${stop.status}`)}
          </Chip>
          {outcome && <span className="text-[14px] font-semibold">{t(outcome)}</span>}
          {read && <ReadChip state={read} />}
        </div>
        <p className="text-[14px] text-ink-2">
          {stop.address}
          {stop.city ? `, ${stop.city}` : ''}
          {stop.province ? ` (${stop.province})` : ''}
        </p>
        {(needs.length > 0 || stop.loadingDm != null) && (
          <ul className="mt-1 flex flex-wrap gap-1.5 text-[13px]">
            {stop.loadingDm != null && (
              <li className="num rounded-full bg-road px-2.5 py-0.5 font-semibold">
                {t('stop.loading', {
                  m: (stop.loadingDm / 10).toLocaleString(tag, { maximumFractionDigits: 1 }),
                })}
              </li>
            )}
            {needs.map((n) => (
              <li key={n} className="rounded-full bg-road px-2.5 py-0.5 text-ink-2">
                {t(`needs.${n}`)}
              </li>
            ))}
          </ul>
        )}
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
        {cargo && <StopPallets stop={stop} tripId={tripId} editable={editable} />}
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
        {cargo && (stop.status === 'DONE' || stop.kind === 'DELIVERY') && (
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
        {cargo && stop.status === 'DONE' && (
          <PodEmail stop={stop} tripId={tripId} editable={editable} />
        )}
      </div>
    </li>
  );
}
