import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import { totals, useKmReport, type KmTotal } from '@/api/reports';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, todayIso } from '@/lib/format';
import { TextField } from '@/ui/Field';
import { Notice, PageHeader, Panel } from '@/ui/Page';

const km = (n: number | null, tag: string) =>
  n === null ? '—' : n.toLocaleString(tag, { maximumFractionDigits: 1 });

function Totals({ title, rows }: { title: string; rows: KmTotal[] }) {
  const { t, tag } = useI18n();
  return (
    <Panel className="p-5">
      <h2 className="mb-3 font-bold">{title}</h2>
      <table className="num w-full text-[14px]">
        <thead className="text-left text-[12px] text-ink-3">
          <tr>
            <th className="py-1 font-semibold">{t('km.who')}</th>
            <th className="py-1 text-right font-semibold">{t('km.trips')}</th>
            <th className="py-1 text-right font-semibold">{t('km.driven')}</th>
            <th className="py-1 text-right font-semibold">{t('km.route')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="py-1.5">{r.label}</td>
              <td className="py-1.5 text-right">{r.trips}</td>
              <td className="py-1.5 text-right font-semibold">{km(r.drivenKm, tag)}</td>
              <td className="py-1.5 text-right text-ink-2">{km(r.routeKm, tag)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}

/** Км по курс, по шофьор и по превозно средство за период до 92 дни (SPEC инв. 60). */
export function Km() {
  const { t, tag } = useI18n();
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const report = useKmReport(from, to);
  const rows = report.data?.trips ?? [];
  const reversed = Boolean(from && to) && from > to;
  const tooLong = report.error instanceof ApiError && report.error.status === 400;
  return (
    <>
      <PageHeader title={t('km.title')} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <TextField
          label={t('km.from')}
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('km.to')}
          type="date"
          min={from || undefined}
          value={to}
          error={reversed ? t('km.reversed') : null}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {tooLong && <Notice tone="error">{t('km.range')}</Notice>}
      {report.error && !tooLong && <Notice tone="error">{t(errorKey(report.error))}</Notice>}
      {report.isFetching && !report.data && (
        <p role="status" className="text-ink-3">
          {t('common.loading')}
        </p>
      )}
      {report.data?.truncated && <Notice>{t('km.truncated')}</Notice>}
      {report.isSuccess && rows.length === 0 && <p className="text-ink-2">{t('km.empty')}</p>}
      {rows.length > 0 && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_360px]">
          <Panel className="overflow-x-auto p-5" scrollLabel={t('nav.km')}>
            <table className="num w-full min-w-[640px] text-[14px]">
              <thead className="text-left text-[12px] text-ink-3">
                <tr>
                  <th className="py-1 font-semibold">{t('km.day')}</th>
                  <th className="py-1 font-semibold">{t('trips.col.driver')}</th>
                  <th className="py-1 font-semibold">{t('editor.vehicle')}</th>
                  <th className="py-1 text-right font-semibold">{t('km.stops')}</th>
                  <th className="py-1 text-right font-semibold">{t('km.odometer')}</th>
                  <th className="py-1 text-right font-semibold">{t('km.driven')}</th>
                  <th className="py-1 text-right font-semibold">{t('km.route')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1.5">{dayLabel(r.date, tag)}</td>
                    <td className="py-1.5">
                      {r.driver ? `${r.driver.firstName} ${r.driver.lastName}` : '—'}
                    </td>
                    <td className="py-1.5">{r.plate ?? '—'}</td>
                    <td className="py-1.5 text-right">
                      {r.stops.done}/{r.stops.total}
                    </td>
                    <td className="py-1.5 text-right text-ink-2">
                      {km(r.odometerStartKm, tag)} → {km(r.odometerEndKm, tag)}
                    </td>
                    <td className="py-1.5 text-right font-semibold">{km(r.drivenKm, tag)}</td>
                    <td className="py-1.5 text-right text-ink-2">{km(r.routeKm, tag)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <div className="flex flex-col gap-4">
            <Totals title={t('km.byDriver')} rows={totals(rows, 'driver')} />
            <Totals title={t('km.byVehicle')} rows={totals(rows, 'vehicle')} />
          </div>
        </div>
      )}
    </>
  );
}
