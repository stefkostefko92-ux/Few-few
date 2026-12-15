import { Link } from 'react-router';
import type { Report } from '@/api/driverReports';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, timeOf, todayIso } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import type { IconName } from '@/ui/icons';
import { Chip } from '@/ui/Page';

/** Какво е съобщил шофьорът — общо за страницата и за изскачащия прозорец (SPEC инв. 81). */
const ICON: Record<Report['kind'], IconName> = {
  DELAY: 'Schedule',
  CHECKLIST: 'Warning',
  STOP_FAILED: 'Error',
};
const DELAY_REASONS = ['TRAFFIC', 'LOADING', 'VEHICLE', 'CUSTOMER', 'OTHER'];
const OUTCOMES = ['DONE', 'PARTIAL', 'REFUSED', 'ABSENT'];

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function useReportWhen() {
  const { t, tag } = useI18n();
  return (iso: string) =>
    t('reports.when', {
      day: dayLabel(todayIso(new Date(iso)), tag, { weekday: undefined }),
      time: timeOf(iso, tag),
    });
}

/** Подробностите по вида: причина и минути, отговорите „не“, изходът на спирката. */
function detail(r: Report, t: ReturnType<typeof useI18n>['t'], tag: string): string | null {
  if (r.kind === 'DELAY') {
    const reason = str(r.meta.reason);
    const minutes = num(r.meta.minutes);
    const eta = str(r.meta.etaAt);
    const parts = [
      reason && minutes !== null
        ? t('reports.delay', {
            reason: DELAY_REASONS.includes(reason)
              ? t(`delay.reason.${reason}` as MessageKey)
              : reason,
            minutes,
          })
        : null,
      eta ? t('delay.eta', { time: timeOf(eta, tag) }) : null,
    ];
    return parts.filter(Boolean).join(' · ') || null;
  }
  if (r.kind === 'CHECKLIST') {
    return t('reports.checklist', {
      issues: num(r.meta.issues) ?? 0,
      critical: num(r.meta.critical) ?? 0,
    });
  }
  const code = str(r.meta.outcomeCode);
  if (!code) return null;
  return t('reports.failed', {
    outcome: OUTCOMES.includes(code) ? t(`outcome.${code}` as MessageKey) : code,
  });
}

export function ReportBody({ report: r, full = false }: { report: Report; full?: boolean }) {
  const { t, tag } = useI18n();
  const when = useReportWhen();
  const text = detail(r, t, tag);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={r.kind === 'DELAY' ? 'live' : 'danger'}>
          <span className="inline-flex items-center gap-1">
            <Icon name={ICON[r.kind]} size={16} />
            {t(`reports.kind.${r.kind}`)}
          </span>
        </Chip>
        <span className="text-[13px] text-ink-3">{when(r.reportedAt)}</span>
      </div>
      <p className="mt-2 text-[15px] font-semibold">{r.driver.name}</p>
      <p className="text-[14px] text-ink-2">
        <Link to={`/viaggi/${r.trip.id}`} className="text-sky-ink hover:underline">
          {r.trip.reference ? t('reports.trip', { ref: r.trip.reference }) : t('reports.tripOpen')}
        </Link>
        {r.stop && (
          <span>
            {' · '}
            {r.stop.name}
            {r.stop.city ? ` (${r.stop.city})` : ''}
          </span>
        )}
      </p>
      {text && <p className="mt-1 text-[14px]">{text}</p>}
      {r.note && <p className="mt-1 text-[14px] text-ink-2">«{r.note}»</p>}
      {full && r.failedItems && r.failedItems.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-[14px]">
          {r.failedItems.map((i, n) => (
            <li key={n} className="flex flex-wrap items-center gap-2">
              <Icon name="Close" size={16} />
              <span>{i.text}</span>
              {i.critical && <Chip tone="danger">{t('reports.critical')}</Chip>}
              {i.note && <span className="text-ink-3">«{i.note}»</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
