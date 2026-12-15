import { useState } from 'react';
import { exciseCsvUrl, useExcise, type ExciseRow } from '@/api/fuelToll';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money, todayIso } from '@/lib/format';
import { Icon } from '@/ui/Icon';
import { SelectField } from '@/ui/Field';
import { Empty, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { litersOf } from './format';

/** Първата година на справката (сървърът приема и по-стари, но Rotta няма транзакции преди 2026). */
const FIRST_YEAR = 2026;

/**
 * Ориентировъчната справка за възстановяването на акциза върху дизела (SPEC инв. 103): по камион и тримесечие,
 * с причината, когато не може да се смята. Не е декларация и не е данъчен съвет — текстът го казва над таблицата.
 */
export function ExcisePanel() {
  const { t, tag } = useI18n();
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [quarter, setQuarter] = useState(Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1);
  const report = useExcise(year, quarter);
  const d = report.data;
  const th = 'py-1 pl-3 text-right font-semibold';
  const extra = (r: ExciseRow) =>
    [
      r.unknownCountryMl > 0 &&
        t('ftx.ex.unknownCountry', { l: litersOf(r.unknownCountryMl, tag) }),
      r.hvoMl > 0 && t('ftx.ex.hvo', { l: litersOf(r.hvoMl, tag) }),
      r.foreignMl > 0 && t('ftx.ex.foreign', { l: litersOf(r.foreignMl, tag) }),
      r.otherMl > 0 && t('ftx.ex.other', { l: litersOf(r.otherMl, tag) }),
    ].filter(Boolean);

  return (
    <Panel className="flex flex-col gap-4 p-6" scrollLabel={t('ftx.ex.title')}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-bold">{t('ftx.ex.title')}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <SelectField
            label={t('ftx.ex.year')}
            value={String(year)}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {Array.from({ length: thisYear + 1 - FIRST_YEAR }, (_, i) => FIRST_YEAR + i).map(
              (y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ),
            )}
          </SelectField>
          <SelectField
            label={t('ftx.ex.quarter')}
            value={String(quarter)}
            onChange={(e) => setQuarter(Number(e.target.value))}
          >
            {[1, 2, 3, 4].map((q) => (
              <option key={q} value={q}>
                {t('fuel.period', { q, y: year })}
              </option>
            ))}
          </SelectField>
          <a
            href={exciseCsvUrl(year, quarter)}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong px-4 font-semibold"
          >
            <Icon name="Download" size={18} />
            {t('ftx.ex.csv')}
          </a>
        </div>
      </div>
      {/* На езика на потребителя; копието на сървъра (`notice`) е за CSV и за клиентите на API. */}
      <p className="rounded-2xl bg-amber-soft px-4 py-3 text-[14px] text-ink" role="note">
        {t('ftx.ex.notice')}
      </p>
      <QueryState query={report} />
      {d && (
        <p className="text-[14px] text-ink-2">
          {t('ftx.ex.deadline', { date: dayLabel(d.deadline, tag, { year: 'numeric' }) })}
        </p>
      )}
      {d && d.rows.length > 0 && <p className="text-[13px] text-ink-3">{t('ftx.ex.kmNote')}</p>}
      {d && d.rows.length === 0 && <Empty icon="Payments" text={t('ftx.ex.empty')} />}
      {d && d.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="num w-full min-w-[820px] text-[14px]">
            <thead className="text-left text-[12px] text-ink-3">
              <tr>
                <th className="py-1 pr-3 font-semibold">{t('ftx.ex.plate')}</th>
                <th className="py-1 pr-3 font-semibold">{t('ftx.euro.label')}</th>
                <th className={th}>{t('ftx.ex.diesel')}</th>
                <th className={th}>{t('ftx.ex.km')}</th>
                <th className={th}>{t('ftx.ex.capped')}</th>
                <th className={th}>{t('ftx.ex.estimate')}</th>
                <th className="py-1 pl-4 font-semibold">{t('ftx.ex.notes')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {d.rows.map((r) => (
                <tr key={r.vehicleId} className="align-top">
                  <td className="py-2 pr-3 font-semibold">{r.plate}</td>
                  <td className="py-2 pr-3">{r.euroClass ? t(`ftx.euro.${r.euroClass}`) : '—'}</td>
                  <td className="py-2 pl-3 text-right">{litersOf(r.dieselMl, tag)}</td>
                  <td className="py-2 pl-3 text-right">
                    {r.km === null ? '—' : r.km.toLocaleString(tag)}
                  </td>
                  <td className="py-2 pl-3 text-right">
                    {r.cappedMl === null ? '—' : litersOf(r.cappedMl, tag)}
                  </td>
                  <td className="py-2 pl-3 text-right font-semibold">
                    {r.estimateCents === null ? '—' : money(r.estimateCents, tag)}
                  </td>
                  <td className="py-2 pl-4 text-[13px]">
                    {r.reasons.map((x) => (
                      <span key={x} className="block text-danger">
                        {t(`ftx.reason.${x}`)}
                      </span>
                    ))}
                    {extra(r).map((x) => (
                      <span key={String(x)} className="block text-ink-2">
                        {x}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line-strong font-bold">
                <td className="py-2" colSpan={5}>
                  {t('ftx.ex.total', { n: d.totals.vehicles })}
                </td>
                <td className="py-2 text-right">{money(d.totals.estimateCents, tag)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Panel>
  );
}
