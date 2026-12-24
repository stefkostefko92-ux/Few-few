import type { SdiStatus, Submission } from '@/api/sdi';
import { useI18n } from '@/i18n/I18n';
import { addDays, todayIso } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { calendarDate, failKey } from './shared';

type Tone = 'live' | 'ok' | 'danger' | 'muted' | 'sky';
const TONE: Record<SdiStatus, Tone> = {
  QUEUED: 'sky',
  SENT: 'sky',
  DELIVERED: 'ok',
  NOT_DELIVERABLE: 'live',
  REJECTED: 'danger',
  DUPLICATE: 'muted',
  INVALID: 'danger',
  FAILED: 'danger',
};

/**
 * Един опит към SdI (SPEC инв. 106): състоянието, името на файла, идентификаторът и какво да се направи — срокът
 * от 5 дни след отказ, уведомяването на клиента при недоставена, причината за неуспех, спряната проверка.
 */
export function Attempt({ s, pdfUrl }: { s: Submission; pdfUrl: string }) {
  const { t, tag } = useI18n();
  const hint = (() => {
    switch (s.status) {
      case 'REJECTED':
        return s.outcomeAt
          ? t('sdi.hint.REJECTED', {
              date: calendarDate(addDays(todayIso(new Date(s.outcomeAt)), 5), tag),
            })
          : null;
      case 'NOT_DELIVERABLE':
        return t('sdi.hint.NOT_DELIVERABLE');
      case 'DUPLICATE':
        return t('sdi.hint.DUPLICATE');
      case 'INVALID':
        return t('sdi.hint.INVALID');
      case 'FAILED':
        return t('sdi.hint.FAILED', { reason: t(failKey(s.error)) });
      case 'SENT':
        if (s.nextAttemptAt !== null) return null;
        return s.error ? t('sdi.pollStopped', { reason: t(failKey(s.error)) }) : t('sdi.pollEnded');
      default:
        return null;
    }
  })();
  return (
    <li className="flex flex-col gap-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t('sdi.attempt', { n: s.attempt })}</span>
        <Chip tone={TONE[s.status]}>{t(`sdi.status.${s.status}`)}</Chip>
        {s.mode === 'TEST' && <Chip tone="muted">{t('sdi.inbox.test')}</Chip>}
      </div>
      <p className="num text-[13px] break-all text-ink-2">{s.fileName}</p>
      {s.identifier && (
        <p className="text-[13px] text-ink-2">{t('sdi.identifier', { id: s.identifier })}</p>
      )}
      {hint && <p className="text-[13px]">{hint}</p>}
      {s.status === 'NOT_DELIVERABLE' && (
        <a
          href={pdfUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-2 text-[14px] font-semibold text-sky-ink hover:underline"
        >
          <Icon name="PictureAsPdf" size={18} />
          {t('sdi.notify')}
        </a>
      )}
      {s.errors && s.errors.length > 0 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer font-semibold">{t('sdi.errors')}</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {s.errors.map((e, i) => (
              <li key={i} className="break-words">
                <span className="num font-semibold">{e.code ?? '—'}</span>
                {e.description ? ` ${e.description}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
