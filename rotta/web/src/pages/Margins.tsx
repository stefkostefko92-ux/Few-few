import { useState } from 'react';
import { Link } from 'react-router';
import { marginCsvUrl, useMarginReport } from '@/api/costs';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { addDays, isIsoDate, money, todayIso } from '@/lib/format';
import { matches } from '@/lib/search';
import { TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { SearchField } from '@/ui/SearchField';
import { VehicleMargins } from '@/margin/VehicleMargins';
import { Empty, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';

/** Приходи, разходи и марж за период (SPEC инв. 72): по клиент и по курс; CSV за Excel. */
/** The server's bound (`routes/costs.ts`): both ends count, so 366 days is `from + 365`. */
const MAX_DAYS = 366;

function periodError(from: string, to: string): MessageKey | null {
  if (!isIsoDate(from) || !isIsoDate(to)) return 'trips.err.period';
  if (from > to) return 'km.reversed';
  return to > addDays(from, MAX_DAYS - 1) ? 'margin.range' : null;
}

const pct = (permille: number | null, tag: string) =>
  permille === null
    ? '—'
    : `${(permille / 10).toLocaleString(tag, { maximumFractionDigits: 1 })} %`;

export function Margins() {
  const { t, tag } = useI18n();
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const period = periodError(from, to);
  const report = useMarginReport(from, to, period === null);
  const d = report.data;
  const [query, setQuery] = useState('');
  // Търсенето филтрира таблиците; сумите горе остават за целия период (идват от сървъра).
  const customers = (d?.byCustomer ?? []).filter((c) => matches(query, c.name));
  const trips = (d?.rows ?? []).filter((r) =>
    matches(
      query,
      new Date(r.date).toLocaleDateString(tag, { timeZone: 'UTC' }),
      r.reference,
      r.customer?.name,
    ),
  );
  const negative = (n: number | null) => (n !== null && n < 0 ? 'text-danger' : '');
  const totalPermille =
    d && d.totals.revenueCents > 0
      ? Math.round((d.totals.marginCents * 1000) / d.totals.revenueCents)
      : null;

  return (
    <>
      <PageHeader title={t('margin.title')}>
        <SearchField label={t('common.search')} value={query} onChange={setQuery} />
        <TextField
          label={t('margin.from')}
          type="date"
          className="num"
          value={from}
          max={to || undefined}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t('margin.to')}
          type="date"
          className="num"
          value={to}
          min={from || undefined}
          max={isIsoDate(from) ? addDays(from, MAX_DAYS - 1) : undefined}
          error={period ? t(period) : null}
          onChange={(e) => setTo(e.target.value)}
        />
        {/* Without a valid period the link would download the server's JSON error, not a CSV. */}
        {period === null && (
          <a
            href={marginCsvUrl(from, to)}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 font-semibold"
          >
            <Icon name="Download" size={18} />
            {t('margin.csv')}
          </a>
        )}
      </PageHeader>
      {period === null && <QueryState query={report} className="mb-4" />}
      {d && period === null && (
        <div className="flex flex-col gap-6">
          <Panel className="grid grid-cols-2 gap-4 p-6 md:grid-cols-4">
            {[
              [t('margin.revenue'), money(d.totals.revenueCents, tag), ''],
              [t('margin.costs'), money(d.totals.costCents, tag), ''],
              [
                t('margin.margin'),
                money(d.totals.marginCents, tag),
                negative(d.totals.marginCents),
              ],
              [t('margin.percent'), pct(totalPermille, tag), negative(totalPermille)],
            ].map(([label, value, cls]) => (
              <div key={label}>
                <p className="text-[13px] text-ink-3">{label}</p>
                <p className={`num text-2xl font-bold ${cls}`}>{value}</p>
              </div>
            ))}
            <p className="col-span-2 text-[12px] text-ink-3 md:col-span-4">
              {t('margin.vatNote')}
              {d.totals.unpriced > 0 && ` ${t('margin.unpriced', { n: d.totals.unpriced })}`}
              {d.truncated && ` ${t('margin.truncated')}`}
            </p>
          </Panel>
          <VehicleMargins report={d} query={query} />
          {d.rows.length === 0 ? (
            <Panel>
              <Empty icon="Payments" text={t('margin.none')} />
            </Panel>
          ) : customers.length === 0 && trips.length === 0 ? (
            <Panel>
              <Empty icon="Search" text={t('common.noMatches', { q: query.trim() })} />
            </Panel>
          ) : (
            <>
              {customers.length > 0 && (
                <Panel className="overflow-x-auto p-5" scrollLabel={t('margin.byCustomer')}>
                  <h2 className="mb-3 font-bold">{t('margin.byCustomer')}</h2>
                  <table className="num w-full min-w-[520px] text-[14px]">
                    <thead className="text-left text-[12px] text-ink-3">
                      <tr>
                        <th className="py-1 font-semibold">{t('invoices.col.customer')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.trips')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.revenue')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.costs')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.margin')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {customers.map((c) => (
                        <tr key={c.customerId ?? '-'}>
                          <td className="py-1.5">{c.name}</td>
                          <td className="py-1.5 text-right">{c.trips}</td>
                          <td className="py-1.5 text-right">{money(c.revenueCents, tag)}</td>
                          <td className="py-1.5 text-right">{money(c.costCents, tag)}</td>
                          <td
                            className={`py-1.5 text-right font-semibold ${negative(c.marginCents)}`}
                          >
                            {money(c.marginCents, tag)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              )}
              {trips.length > 0 && (
                <Panel className="overflow-x-auto p-5" scrollLabel={t('margin.byTrip')}>
                  <h2 className="mb-3 font-bold">{t('margin.byTrip')}</h2>
                  <table className="num w-full min-w-[720px] text-[14px]">
                    <thead className="text-left text-[12px] text-ink-3">
                      <tr>
                        <th className="py-1 font-semibold">{t('invoices.col.date')}</th>
                        <th className="py-1 font-semibold">{t('invoices.col.customer')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.revenue')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.costs')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.margin')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.percent')}</th>
                        <th className="py-1 text-right font-semibold">{t('margin.perKm')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {trips.map((r) => (
                        <tr key={r.id}>
                          <td className="py-1.5">
                            <Link to={`/viaggi/${r.id}`} className="text-sky-ink hover:underline">
                              {new Date(r.date).toLocaleDateString(tag, { timeZone: 'UTC' })}
                              {r.reference ? ` · ${r.reference}` : ''}
                            </Link>
                          </td>
                          <td className="py-1.5">{r.customer?.name ?? '—'}</td>
                          <td className="py-1.5 text-right">
                            {r.priceCents === null ? '—' : money(r.priceCents, tag)}
                          </td>
                          <td className="py-1.5 text-right">{money(r.totalCostCents, tag)}</td>
                          <td
                            className={`py-1.5 text-right font-semibold ${negative(r.marginCents)}`}
                          >
                            {r.marginCents === null ? '—' : money(r.marginCents, tag)}
                          </td>
                          <td className={`py-1.5 text-right ${negative(r.marginPermille)}`}>
                            {pct(r.marginPermille, tag)}
                          </td>
                          <td className="py-1.5 text-right text-ink-2">
                            {r.revenuePerKmCents === null ? '—' : money(r.revenuePerKmCents, tag)} ·{' '}
                            {r.costPerKmCents === null ? '—' : money(r.costPerKmCents, tag)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}
