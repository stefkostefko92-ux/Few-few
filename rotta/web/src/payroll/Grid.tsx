import { DAY_SOURCES, type Grid as GridData, type GridRow } from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { daysOf, hm, isSunday, SOURCE_CLASS, STATUS_TONE, weekdayShort } from './format';

/**
 * Решетката шофьори × дни (SPEC инв. 91): работното време на деня, цветът — източникът (с име в подсказката),
 * точката — сигнал за деня. Сборовете стоят до името, за да се виждат без хоризонтално превъртане. Името отваря месеца на шофьора.
 */
export function PayrollGrid({ grid, onOpen }: { grid: GridData; onOpen: (row: GridRow) => void }) {
  const { t, tag } = useI18n();
  const days = daysOf(grid.month);
  return (
    <div className="overflow-x-auto">
      <table className="num w-full border-separate border-spacing-0 text-[12.5px]">
        <caption className="sr-only">{t('pay.title')}</caption>
        <thead className="text-ink-3">
          <tr>
            <th
              scope="col"
              className="sticky left-0 z-10 bg-panel px-2 py-1.5 text-left text-[12px] font-semibold"
            >
              {t('pay.col.driver')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right text-[12px] font-semibold">
              {t('pay.col.work')}
            </th>
            <th scope="col" className="px-2 py-1.5 text-right text-[12px] font-semibold">
              {t('pay.col.overtime')}
            </th>
            <th
              scope="col"
              className="px-2 py-1.5 text-left text-[12px] font-semibold whitespace-nowrap"
            >
              {t('pay.warnings')}
            </th>
            {days.map((d) => (
              <th
                key={d}
                scope="col"
                className={`w-10 min-w-10 px-0.5 py-1.5 text-center text-[11px] leading-tight font-semibold ${
                  isSunday(d) ? 'text-danger' : ''
                }`}
              >
                <span className="block">{weekdayShort(d, tag)}</span>{' '}
                <span className="block">{Number(d.slice(8))}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {grid.drivers.map((row) => {
            const byDate = new Map(row.days.map((d) => [d.date, d]));
            const name = `${row.lastName} ${row.firstName}`;
            return (
              <tr key={row.id} className="border-t border-line">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-t border-line bg-panel px-2 py-1.5 text-left font-normal"
                >
                  <button
                    type="button"
                    onClick={() => onOpen(row)}
                    className="flex flex-col items-start gap-0.5 rounded-lg text-left hover:underline"
                  >
                    <span className="font-semibold whitespace-nowrap">{name}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-3">
                      {row.payrollCode && <span>{row.payrollCode}</span>}
                      <Chip tone={STATUS_TONE[row.status]}>{t(`pay.status.${row.status}`)}</Chip>
                    </span>
                  </button>
                </th>
                <td className="border-t border-line px-2 text-right font-semibold">
                  {hm(row.totals.workMin) || '0:00'}
                </td>
                <td className="border-t border-line px-2 text-right">
                  {hm(row.totals.overtimeMin)}
                </td>
                <td className="border-t border-line px-2 whitespace-nowrap text-ink-2">
                  {row.warnings.length > 0 && t('pay.warnCount', { n: row.warnings.length })}
                </td>
                {days.map((date) => {
                  const d = byDate.get(date);
                  const source = d?.source ?? null;
                  // Отсъствието (инв. 92) е само „Assenza“ и времето — видът не стига до решетката.
                  const absence =
                    d && d.absenceMin > 0 ? t('abs.cell', { h: hm(d.absenceMin) }) : null;
                  const title = [source ? t(`pay.source.${source}`) : null, absence]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <td
                      key={date}
                      title={title || undefined}
                      className="border-t border-line p-0.5 text-center"
                    >
                      {d && d.workMin !== 0 ? (
                        <span
                          className={`relative block rounded-md px-0.5 py-1 ${
                            source ? SOURCE_CLASS[source] : ''
                          }`}
                        >
                          {hm(d.workMin)}
                          {d.warnings > 0 && (
                            <span
                              aria-label={t('pay.warnCount', { n: d.warnings })}
                              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-danger"
                            />
                          )}
                          {absence && (
                            <span
                              aria-label={absence}
                              className="absolute -bottom-0.5 -left-0.5 h-2 w-2 rounded-full bg-sky-ink"
                            />
                          )}
                        </span>
                      ) : absence ? (
                        <span
                          aria-label={absence}
                          className="block rounded-md bg-road px-0.5 py-1 text-sky-ink"
                        >
                          <Icon name="PersonOff" size={14} />
                        </span>
                      ) : (
                        <span className="text-ink-3">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Легендата на цветовете — същите имена като в подсказката на клетката. */
export function SourceLegend({ absences = false }: { absences?: boolean }) {
  const { t } = useI18n();
  return (
    <ul className="flex flex-wrap gap-2 text-[12.5px]">
      {DAY_SOURCES.map((s) => (
        <li key={s} className={`rounded-md px-2 py-0.5 ${SOURCE_CLASS[s]}`}>
          {t(`pay.source.${s}`)}
        </li>
      ))}
      <li className="flex items-center gap-1.5 px-1 text-ink-2">
        <span className="h-2 w-2 rounded-full bg-danger" />
        {t('pay.warnings')}
      </li>
      {absences && (
        <li className="flex items-center gap-1.5 px-1 text-ink-2">
          <Icon name="PersonOff" size={14} className="text-sky-ink" />
          {t('abs.absent')}
        </li>
      )}
    </ul>
  );
}
