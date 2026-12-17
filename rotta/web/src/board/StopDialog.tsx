import { Link } from 'react-router';
import { DelayNote } from './DelayNote';
import type { BoardStop } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { money, timeOf } from '@/lib/format';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { isLate } from './route';

const OUTCOMES = ['DONE', 'PARTIAL', 'REFUSED', 'ABSENT'] as const;
const outcomeKey = (code: string | null): MessageKey | null =>
  code && (OUTCOMES as readonly string[]).includes(code) ? (`outcome.${code}` as MessageKey) : null;

/** Подробностите за една спирка от таблото: какво, кога, резултат, доказателства, POD. */
export function StopDialog({
  stop,
  tripId,
  now,
  onClose,
}: {
  stop: BoardStop | null;
  tripId: string | null;
  now: number;
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const s = stop;
  const late = s ? isLate(s, now) : false;
  const outcome = s ? outcomeKey(s.outcomeCode) : null;
  return (
    <Dialog
      open={s !== null}
      title={s ? `${s.seq}. ${s.name}` : ''}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      {s && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="muted">{t(`stop.kind.${s.kind}`)}</Chip>
            <Chip tone={s.status === 'DONE' ? 'ok' : s.status === 'FAILED' ? 'danger' : 'sky'}>
              {t(`stop.status.${s.status}`)}
            </Chip>
            {late && <Chip tone="danger">{t('stop.late')}</Chip>}
            {s.status === 'PENDING' && s.nearAt && <Chip tone="sky">{t('eta.near')}</Chip>}
            {outcome && <span className="text-[14px] font-semibold">{t(outcome)}</span>}
          </div>
          {s.delay && <DelayNote delay={s.delay} />}
          {s.status === 'PENDING' && s.eta && (
            <p className="num text-[14px] text-ink-2">
              {t('eta.board', { time: timeOf(s.eta, tag) })}
            </p>
          )}
          {(s.city || s.province) && (
            <p className="text-ink-2">
              {s.city}
              {s.province ? ` (${s.province})` : ''}
            </p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[14px]">
            {s.requiredAt && (
              <>
                <dt className="text-ink-3">
                  <Icon name="Schedule" size={16} />
                  <span className="sr-only">{t('stop.dt.by')}</span>
                </dt>
                <dd className="num">{t('stop.by', { time: timeOf(s.requiredAt, tag) })}</dd>
              </>
            )}
            {s.windowFrom && s.windowTo && (
              <>
                <dt className="text-ink-3">
                  <Icon name="Schedule" size={16} />
                  <span className="sr-only">{t('stop.dt.window')}</span>
                </dt>
                <dd className="num">
                  {t('stop.window', {
                    from: timeOf(s.windowFrom, tag),
                    to: timeOf(s.windowTo, tag),
                  })}
                </dd>
              </>
            )}
            {s.completedAt && (
              <>
                <dt className="text-ink-3">
                  <Icon name="CheckCircle" size={16} />
                  <span className="sr-only">{t('stop.dt.closed')}</span>
                </dt>
                <dd className="num">{t('stop.closedAt', { time: timeOf(s.completedAt, tag) })}</dd>
              </>
            )}
            {s.parcels.total > 0 && (
              <>
                <dt className="text-ink-3">
                  <Icon name="Inventory2" size={16} />
                  <span className="sr-only">{t('stop.dt.parcels')}</span>
                </dt>
                <dd className="num">
                  {t('stop.parcels', { scanned: s.parcels.scanned, total: s.parcels.total })}
                </dd>
              </>
            )}
            {s.expectedCents !== null && (
              <>
                <dt className="text-ink-3">
                  <Icon name="Payments" size={16} />
                  <span className="sr-only">{t('stop.dt.cod')}</span>
                </dt>
                <dd className="num">
                  {t('stop.cod', { amount: money(s.expectedCents, tag) })}
                  {s.collectedCents !== null && (
                    <span className="ml-2 font-semibold">
                      {t('stop.collected', { amount: money(s.collectedCents, tag) })}
                    </span>
                  )}
                </dd>
              </>
            )}
            {s.proofs > 0 && (
              <>
                <dt className="text-ink-3">
                  <Icon name="PhotoCamera" size={16} />
                  <span className="sr-only">{t('stop.dt.proofs')}</span>
                </dt>
                <dd>{t('stop.proofs', { n: s.proofs })}</dd>
              </>
            )}
          </dl>
          <div className="flex flex-wrap gap-2 pt-2">
            {s.status === 'DONE' && s.kind !== 'RETURN' && (
              <a
                className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 font-semibold hover:border-ink-3"
                href={`/api/v1/stops/${s.id}/pod.pdf`}
                target="_blank"
                rel="noopener"
              >
                <Icon name="PictureAsPdf" size={18} />
                {t('stop.pod')}
              </a>
            )}
            {tripId && (
              <Link
                to={`/viaggi/${tripId}`}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-sky px-4 font-semibold text-on-sky"
              >
                <Icon name="Route" size={18} />
                {t('stop.openTrip')}
              </Link>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
