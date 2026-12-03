import { useState } from 'react';
import { ApiError } from '@/api/client';
import {
  deliveriesCsvUrl,
  useCheckDeliveries,
  useDeliveries,
  type DeliveryRow,
} from '@/api/deliveries';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel, timeOf, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Confirm } from '@/ui/Confirm';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Chip, Notice } from '@/ui/Page';

/**
 * Доставките на шофьора за календарния месец (SPEC инв. 78). „Azzera dopo la verifica“ нулира само брояча
 * „da verificare“ — историята за месеца остава. Офисът праща броя, който вижда; друг брой → 409 и нов прочит.
 */

const OUTCOMES = ['DONE', 'PARTIAL', 'REFUSED', 'ABSENT'] as const;

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** Доставките по дни в Италия, най-новите първи (сървърът ги връща подредени). */
function byDay(rows: DeliveryRow[]): [string, DeliveryRow[]][] {
  const days = new Map<string, DeliveryRow[]>();
  for (const r of rows) {
    const day = todayIso(new Date(r.completedAt));
    days.set(day, [...(days.get(day) ?? []), r]);
  }
  return [...days.entries()];
}

export function Deliveries({
  driver,
  onClose,
}: {
  driver: { id: string; name: string };
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const current = todayIso().slice(0, 7);
  const [month, setMonth] = useState(current);
  const data = useDeliveries(driver.id, month);
  const check = useCheckDeliveries(driver.id);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; key: MessageKey } | null>(null);
  const d = data.data;

  const monthLabel = (m: string) => {
    const [y, mm] = m.split('-').map(Number) as [number, number];
    return new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      new Date(Date.UTC(y, mm - 1, 1)),
    );
  };
  const when = (iso: string) =>
    `${dayLabel(todayIso(new Date(iso)), tag, { weekday: undefined })} ${timeOf(iso, tag)}`;
  const outcome = (code: string | null) =>
    code && (OUTCOMES as readonly string[]).includes(code)
      ? t(`outcome.${code}` as MessageKey)
      : (code ?? '');

  const runCheck = () => {
    if (confirm === null) return;
    setNotice(null);
    check.mutate(confirm, {
      onSuccess: () => setNotice({ tone: 'ok', key: 'deliveries.checkDone' }),
      onError: (e) =>
        setNotice({
          tone: 'error',
          key:
            e instanceof ApiError && e.code === 'CHECK_CHANGED'
              ? 'deliveries.changed'
              : 'error.validation',
        }),
      onSettled: () => setConfirm(null),
    });
  };

  return (
    <>
      <Dialog
        open
        title={t('deliveries.title', { name: driver.name })}
        onClose={onClose}
        closeLabel={t('common.close')}
        wide
      >
        <div className="flex flex-col gap-5">
          <p className="text-[14px] text-ink-2">{t('deliveries.lead')}</p>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              small
              variant="ghost"
              icon="ChevronLeft"
              aria-label={t('deliveries.prev')}
              onClick={() => setMonth(shiftMonth(month, -1))}
            />
            <span className="min-w-40 text-center font-bold capitalize" aria-live="polite">
              {monthLabel(month)}
            </span>
            <Button
              small
              variant="ghost"
              icon="ChevronRight"
              aria-label={t('deliveries.next')}
              disabled={month >= current}
              onClick={() => setMonth(shiftMonth(month, 1))}
            />
            <a
              href={deliveriesCsvUrl(driver.id, month)}
              className="ml-auto inline-flex h-9 items-center gap-2 rounded-full border border-line-strong px-4 text-[14px] font-semibold"
            >
              <Icon name="Download" size={18} />
              {t('deliveries.csv')}
            </a>
          </div>

          {d && (
            <div className="flex flex-wrap items-center gap-6 rounded-xl border border-line px-5 py-4">
              <div>
                <div
                  className="num text-[40px] leading-none font-bold"
                  data-testid="deliveries-total"
                >
                  {d.total}
                </div>
                <div className="text-[13px] text-ink-3">{t('deliveries.total')}</div>
              </div>
              <div className="min-w-48 flex-1">
                <div className="font-semibold">{t('deliveries.pending', { n: d.pending })}</div>
                <div className="text-[13px] text-ink-3">
                  {d.lastCheckAt
                    ? t('deliveries.lastCheck', { date: when(d.lastCheckAt) })
                    : t('deliveries.neverChecked')}
                </div>
              </div>
              <Button
                variant="primary"
                icon="DoneAll"
                disabled={d.pending === 0 || check.isPending}
                onClick={() => setConfirm(d.pending)}
              >
                {t('deliveries.check')}
              </Button>
            </div>
          )}
          {notice && <Notice tone={notice.tone}>{t(notice.key)}</Notice>}
          {d?.truncated && <Notice tone="error">{t('deliveries.truncated')}</Notice>}
          {data.isPending && <p className="text-ink-3">{t('common.loading')}</p>}

          {d && d.items.length === 0 && <p className="text-ink-3">{t('deliveries.empty')}</p>}
          {d &&
            byDay(d.items).map(([day, rows]) => (
              <section key={day}>
                <h3 className="mb-1 text-[13px] font-bold text-ink-2 capitalize">
                  {dayLabel(day, tag)}
                </h3>
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {rows.map((r) => (
                    <li key={r.stopId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                      <span className="num w-12 text-[14px] text-ink-3">
                        {timeOf(r.completedAt, tag)}
                      </span>
                      <span className="min-w-40 flex-1">
                        <span className="font-semibold">{r.name}</span>
                        {r.city && <span className="text-ink-3"> · {r.city}</span>}
                        {r.reference && (
                          <span className="block text-[12px] text-ink-3">
                            {t('deliveries.trip', { ref: r.reference })}
                          </span>
                        )}
                      </span>
                      <Chip tone={r.checked ? 'ok' : 'live'}>
                        {t(r.checked ? 'deliveries.checked' : 'deliveries.unchecked')}
                      </Chip>
                    </li>
                  ))}
                </ul>
              </section>
            ))}

          {d && d.failed.length > 0 && (
            <section>
              <h3 className="mb-1 font-bold">{t('deliveries.failed', { n: d.failedCount })}</h3>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {d.failed.map((r) => (
                  <li key={r.stopId} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <span className="num text-[14px] text-ink-3">{when(r.completedAt)}</span>
                    <span className="min-w-40 flex-1 font-semibold">{r.name}</span>
                    <Chip tone="danger">{outcome(r.outcomeCode)}</Chip>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d && d.checks.length > 0 && (
            <section>
              <h3 className="mb-1 font-bold">{t('deliveries.checks')}</h3>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {d.checks.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center gap-3 px-3 py-2 text-[14px]"
                  >
                    <span className="num text-ink-2">{when(c.checkedAt)}</span>
                    <span className="font-semibold">
                      {t('deliveries.checkCount', { n: c.deliveries })}
                    </span>
                    {c.by && <span className="text-ink-3">{c.by}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </Dialog>
      <Confirm
        open={confirm !== null}
        title={t('deliveries.check')}
        text={t('deliveries.checkConfirm', { n: confirm ?? 0, name: driver.name })}
        action={t('deliveries.check')}
        cancel={t('common.cancel')}
        close={t('common.close')}
        busy={check.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={runCheck}
      />
    </>
  );
}
