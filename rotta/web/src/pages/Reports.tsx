import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  useAlertSound,
  useReportSummary,
  useReports,
  useTakeReport,
  type ReportStatus,
} from '@/api/driverReports';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import { MaintenanceLink } from '@/reports/MaintenanceLink';
import { ReportBody, useReportWhen } from '@/reports/ReportBody';
import { Button } from '@/ui/Button';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';

/**
 * „Segnalazioni“ (SPEC инв. 81): отворените и поетите сигнали на шофьорите. Всяка роля в офиса чете; DISPATCHER и
 * нагоре поема и избира звука и известията на работния плот.
 */
const TABS: { id: ReportStatus; label: 'reports.tab.open' | 'reports.tab.taken' }[] = [
  { id: 'open', label: 'reports.tab.open' },
  { id: 'taken', label: 'reports.tab.taken' },
];

export function Reports() {
  const { t } = useI18n();
  const me = useSession();
  const [tab, setTab] = useState<ReportStatus>('open');
  const list = useReports(tab);
  const summary = useReportSummary(true);
  const take = useTakeReport();
  const when = useReportWhen();
  const dispatcher = can(me, 'DISPATCHER') && !me.support;
  // Сервизът е за MANAGER+ (сумите, инв. 94); поддръжката само чете.
  const manager = can(me, 'MANAGER') && !me.support;
  const reports = (list.data?.pages ?? []).flatMap((p) => p.reports);
  const taken = take.error instanceof ApiError && take.error.code === 'ALREADY_TAKEN';
  const pick = (next: ReportStatus) => {
    setTab(next);
    take.reset();
  };

  return (
    <>
      <PageHeader title={t('reports.title')} />
      <p className="mb-4 max-w-[72ch] text-[14px] text-ink-2">{t('reports.lead')}</p>
      {dispatcher && <AlertSettings />}
      <div role="tablist" aria-label={t('reports.title')} className="mb-4 flex flex-wrap gap-2">
        {TABS.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            id={`reports-tab-${x.id}`}
            aria-selected={tab === x.id}
            aria-controls="reports-panel"
            tabIndex={tab === x.id ? 0 : -1}
            onClick={() => pick(x.id)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              e.preventDefault();
              const other = TABS.find((o) => o.id !== x.id)!;
              pick(other.id);
              document.getElementById(`reports-tab-${other.id}`)?.focus();
            }}
            className={`h-9 rounded-full px-4 text-[14px] font-semibold ${
              tab === x.id
                ? 'bg-sky text-on-sky'
                : 'border border-line-strong text-ink-2 hover:bg-road'
            }`}
          >
            {t(x.label)}
            {x.id === 'open' && summary.data ? ` · ${summary.data}` : ''}
          </button>
        ))}
      </div>
      {taken && (
        <div className="mb-3">
          <Notice tone="info">{t('reports.alreadyTaken')}</Notice>
        </div>
      )}
      {take.error && !taken && (
        <div className="mb-3">
          <Notice tone="error">{t(errorKey(take.error))}</Notice>
        </div>
      )}
      <Panel className="p-2">
        <div role="tabpanel" id="reports-panel" aria-labelledby={`reports-tab-${tab}`}>
          {list.isError ? (
            <div className="p-4">
              <Notice tone="error">{t(errorKey(list.error))}</Notice>
            </div>
          ) : list.isPending ? (
            <p role="status" className="p-4 text-ink-3">
              {t('common.loading')}
            </p>
          ) : reports.length === 0 ? (
            <Empty
              icon="Report"
              text={t(tab === 'open' ? 'reports.empty.open' : 'reports.empty.taken')}
            />
          ) : (
            <ul className="divide-y divide-line">
              {reports.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start gap-4 px-4 py-4">
                  <div className="min-w-0 flex-1">
                    <ReportBody report={r} full />
                  </div>
                  {manager && <MaintenanceLink report={r} />}
                  {r.takenAt ? (
                    <p className="text-[13px] text-ink-3">
                      {r.takenBy
                        ? t('reports.taken', { name: r.takenBy, when: when(r.takenAt) })
                        : t('reports.takenNoName', { when: when(r.takenAt) })}
                    </p>
                  ) : (
                    dispatcher && (
                      <Button
                        small
                        variant="primary"
                        icon="Check"
                        disabled={take.isPending}
                        onClick={() => take.mutate(r.id)}
                      >
                        {t('reports.take')}
                      </Button>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <div className="p-3">
              <Button
                small
                disabled={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {t('reports.loadMore')}
              </Button>
            </div>
          )}
        </div>
      </Panel>
    </>
  );
}

/** Звукът е в базата (инв. 50); известието на работния плот иска разрешение от браузъра. */
function AlertSettings() {
  const { t } = useI18n();
  const me = useSession();
  const sound = useAlertSound();
  const supported = typeof Notification !== 'undefined';
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');
  const on = me.prefs.alertSound !== false;
  return (
    <div className="mb-5 flex flex-col gap-2 text-[14px]">
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          className="h-4 w-4"
          checked={on}
          disabled={sound.isPending}
          onChange={(e) => sound.mutate(e.target.checked)}
        />
        {t('reports.sound')}
      </label>
      <p className="text-[13px] text-ink-3">{t('reports.sound.hint')}</p>
      {supported &&
        (permission === 'granted' ? (
          <p className="text-[13px] text-ink-3">{t('reports.desktop.on')}</p>
        ) : permission === 'denied' ? (
          <p className="text-[13px] text-ink-3">{t('reports.desktop.blocked')}</p>
        ) : (
          <div>
            <Button
              small
              icon="Report"
              onClick={() => void Notification.requestPermission().then(setPermission)}
            >
              {t('reports.desktop.enable')}
            </Button>
          </div>
        ))}
    </div>
  );
}
