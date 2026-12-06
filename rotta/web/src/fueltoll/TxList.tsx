import { useState } from 'react';
import { TX_KINDS, useVehicleTx, type TxKind, type VehicleTx } from '@/api/fuelToll';
import { useI18n } from '@/i18n/I18n';
import { addDays, currentMonth, money, shiftMonth } from '@/lib/format';
import { matches } from '@/lib/search';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Field';
import { Empty, Notice, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { litersOf } from './format';

type Filter = 'ALL' | TxKind;

/** Транзакциите по месец (SPEC инв. 103): по камион, без шофьор; до 5000 на заявка. */
export function TxList({ query }: { query: string }) {
  const { t, tag } = useI18n();
  const [month, setMonth] = useState(currentMonth());
  const [filter, setFilter] = useState<Filter>('ALL');
  const list = useVehicleTx(
    `${month}-01`,
    addDays(`${shiftMonth(month, 1)}-01`, -1),
    filter === 'ALL' ? null : filter,
  );
  const rows = (list.data?.tx ?? []).filter((x) =>
    matches(query, x.vehicle.plate, x.station, x.entry, x.exit, x.docNumber),
  );
  const monthName = new Date(`${month}-01T12:00:00Z`).toLocaleDateString(tag, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const when = (iso: string) =>
    new Date(iso).toLocaleString(tag, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Europe/Rome',
    });
  const what = (x: VehicleTx) =>
    x.kind === 'FUEL'
      ? `${t(`ftx.product.${x.product ?? 'OTHER'}` as 'ftx.product.OTHER')} · ${litersOf(x.ml ?? 0, tag)} l`
      : [x.entry, x.exit].filter(Boolean).join(' → ') || t('ftx.kind.TOLL');

  return (
    <Panel className="flex flex-col gap-4 p-6" scrollLabel={t('ftx.tx.title')}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-bold">{t('ftx.tx.title')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            small
            variant="ghost"
            icon="ChevronLeft"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            {t('ftx.tx.prev')}
          </Button>
          <span className="min-w-36 text-center font-semibold first-letter:uppercase">
            {monthName}
          </span>
          <Button
            small
            variant="ghost"
            icon="ChevronRight"
            disabled={month >= currentMonth()}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            {t('ftx.tx.next')}
          </Button>
          <Segmented<Filter>
            label={t('ftx.tx.kind')}
            value={filter}
            onChange={setFilter}
            options={(['ALL', ...TX_KINDS] as const).map((k) => ({
              value: k,
              label: k === 'ALL' ? t('ftx.tx.all') : t(`ftx.kind.${k}`),
            }))}
          />
        </div>
      </div>
      <QueryState query={list} />
      {list.data?.truncated && <Notice>{t('ftx.tx.truncated')}</Notice>}
      {list.data && rows.length === 0 && <Empty icon="Search" text={t('ftx.tx.empty')} />}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-[14px]">
            <thead className="text-left text-[12px] text-ink-3">
              <tr>
                <th className="py-1 pr-4 font-semibold">{t('ftx.tx.when')}</th>
                <th className="py-1 pr-4 font-semibold">{t('ftx.ex.plate')}</th>
                <th className="py-1 pr-4 font-semibold">{t('ftx.tx.what')}</th>
                <th className="py-1 pr-4 font-semibold">{t('ftx.tx.where')}</th>
                <th className="py-1 text-right font-semibold">{t('ftx.tx.net')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((x) => (
                <tr key={x.id}>
                  <td className="num whitespace-nowrap py-1.5 pr-4 text-ink-2">{when(x.at)}</td>
                  <td className="num whitespace-nowrap py-1.5 pr-4 font-semibold">
                    {x.vehicle.plate}
                  </td>
                  <td className="py-1.5 pr-4">{what(x)}</td>
                  <td className="py-1.5 pr-4 text-ink-2">
                    {[x.station, x.country, x.cardLast4 && `•••• ${x.cardLast4}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="num whitespace-nowrap py-1.5 text-right">
                    {money(x.netCents, tag)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
