import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  useContractNotices,
  useIssueNotice,
  useResendNotice,
  type ContractNotice,
} from '@/api/contract-notices';
import type { Reauth } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { addDays, dayLabel, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice, Panel } from '@/ui/Page';
import { ReauthDialog } from './Reauth';

/**
 * Известието за нова версия на договора (SPEC инв. 110, т. 8.2 от условията): версията е от кода, датата е поне
 * 30 дни напред; писмата отиват до титулярите, а мастърът вижда кои не са тръгнали и ги праща пак.
 */
const CODES = new Set([
  'NOTICE_TOO_SOON',
  'NOTICE_TOO_LATE',
  'NOTICE_EXISTS',
  'SMTP_MISSING',
  'CHANGES_MISSING',
]);

type Asking = { kind: 'issue' } | { kind: 'resend'; id: string } | null;

function Sent({ n, onResend }: { n: ContractNotice; onResend: (id: string) => void }) {
  const { t, tag } = useI18n();
  const date = dayLabel(n.effectiveOn, tag, { weekday: undefined, year: 'numeric' });
  return (
    <li className="rounded-lg border border-line p-4">
      <p className="font-semibold">{t('notice.item', { version: n.version, date })}</p>
      <p className="num text-[13px] text-ink-3">{t('notice.counts', n.counts)}</p>
      {n.later.length > 0 && (
        <>
          <p className="mt-2 text-[13px] font-semibold">{t('notice.later')}</p>
          <ul className="num text-[13px]">
            {n.later.map((l, i) => (
              <li key={`${l.companyName}-${i}`}>
                {t('notice.laterItem', {
                  company: l.companyName,
                  email: l.email ?? '—',
                  date: dayLabel(l.effectiveOn, tag, { weekday: undefined, year: 'numeric' }),
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      {n.failed.length > 0 && (
        <>
          <p className="mt-2 text-[13px] font-semibold">{t('notice.failed')}</p>
          <ul className="text-[13px]">
            {n.failed.map((f, i) => (
              <li key={`${f.companyName}-${i}`}>
                {f.companyName}
                {f.email ? ` — ${f.email}` : ''}: {t(`notice.err.${f.error}` as MessageKey)}
              </li>
            ))}
          </ul>
          <div className="mt-2">
            <Button icon="Send" onClick={() => onResend(n.id)}>
              {t('notice.resend')}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

export function ContractNoticePanel() {
  const { t, locale } = useI18n();
  const q = useContractNotices();
  const issue = useIssueNotice();
  const resend = useResendNotice();
  const min = addDays(todayIso(), q.data?.minDays ?? 30);
  const [date, setDate] = useState(min);
  const [asking, setAsking] = useState<Asking>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const busy = issue.isPending || resend.isPending;

  function next(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(null);
    setAsking({ kind: 'issue' });
  }
  async function confirm(r: Reauth) {
    if (!asking) return;
    try {
      if (asking.kind === 'issue') {
        await issue.mutateAsync({ effectiveOn: date, ...r });
        setDone(t('notice.sent'));
      } else {
        await resend.mutateAsync({ id: asking.id, ...r });
        setDone(t('notice.resent'));
      }
      setAsking(null);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : null;
      if (code !== 'REAUTH_FAILED') setAsking(null);
      setError(
        code === 'REAUTH_FAILED'
          ? t('master.err.REAUTH_FAILED')
          : code && CODES.has(code)
            ? t(`notice.e.${code}` as MessageKey)
            : t('error.validation'),
      );
    }
  }

  const data = q.data;
  const current = data?.notices.find((n) => n.version === data.contractVersion);
  const changes = data?.changes?.[locale] ?? data?.changes?.it ?? null;
  return (
    <Panel className="p-6">
      <h2 className="mb-1 text-lg font-bold">{t('notice.title')}</h2>
      <p className="mb-4 text-[13px] text-ink-3">{t('notice.lead')}</p>
      {data && (
        <>
          <p className="mb-2 font-semibold">
            {t('notice.version', { version: data.contractVersion })}
          </p>
          {current ? (
            <Notice tone="ok">{t('notice.done', { version: current.version })}</Notice>
          ) : changes ? (
            <form onSubmit={next} className="flex flex-col gap-4">
              <div>
                <p className="mb-1 text-[13px] font-semibold">{t('notice.changes')}</p>
                <ul className="list-disc pl-5 text-[13px]">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <TextField
                  label={t('notice.effectiveOn')}
                  hint={t('notice.effectiveHint')}
                  type="date"
                  required
                  min={min}
                  className="num"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
                <Button type="submit" variant="primary" icon="Lock" disabled={busy}>
                  {t('notice.send')}
                </Button>
              </div>
            </form>
          ) : (
            <Notice tone="error">{t('notice.noChanges')}</Notice>
          )}
          {(error || done) && !asking && (
            <div className="mt-4">
              <Notice tone={error ? 'error' : 'ok'}>{error ?? done}</Notice>
            </div>
          )}
          {data.notices.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-bold">{t('notice.list')}</h3>
              <ul className="flex flex-col gap-3">
                {data.notices.map((n) => (
                  <Sent
                    key={n.id}
                    n={n}
                    onResend={(id) => {
                      setError(null);
                      setDone(null);
                      setAsking({ kind: 'resend', id });
                    }}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <ReauthDialog
        open={asking !== null}
        busy={busy}
        error={error}
        onConfirm={(r) => void confirm(r)}
        onClose={() => setAsking(null)}
      />
    </Panel>
  );
}
