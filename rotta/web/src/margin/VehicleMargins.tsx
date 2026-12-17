import type { MarginReport } from '@/api/costs';
import { useI18n } from '@/i18n/I18n';
import { money } from '@/lib/format';
import { matches } from '@/lib/search';
import { Icon } from '@/ui/Icon';
import { Panel } from '@/ui/Page';

/**
 * Маржът по камион (SPEC инв. 94): курсовете му, разходите им и сервизът в периода; ремаркетата — само сервизът.
 * Показва се и без курсове, щом има сервиз в периода. С картите за гориво и пътните такси (инв. 103) — още
 * внесените разходи, литрите на 100 km и предупреждение, ако същият вид е въведен и ръчно по курс.
 */
export function VehicleMargins({
  report,
  query,
}: {
  report: Pick<MarginReport, 'byVehicle' | 'trailers'>;
  query: string;
}) {
  const { t, tag } = useI18n();
  const vehicles = report.byVehicle.filter((v) => matches(query, v.plate));
  const trailers = report.trailers.filter((v) => matches(query, v.plate));
  if (vehicles.length === 0 && trailers.length === 0) return null;
  const negative = (n: number) => (n < 0 ? 'text-danger' : '');
  const imported = vehicles.some((v) => v.fuelCardCents > 0 || v.tollCents > 0);
  const overlaps = vehicles.filter((v) => v.overlap.length > 0);
  const per100 = (ml: number | null) =>
    ml === null ? '—' : (ml / 1000).toLocaleString(tag, { maximumFractionDigits: 1 });
  const th = 'py-1 text-right font-semibold';
  return (
    <Panel className="overflow-x-auto p-5" scrollLabel={t('margin.byVehicle')}>
      <h2 className="mb-1 font-bold">{t('margin.byVehicle')}</h2>
      <p className="mb-3 text-[12px] text-ink-3">
        {t('margin.vehicleNote')}
        {imported && ` ${t('ftx.margin.note')}`}
      </p>
      {vehicles.length > 0 && (
        <table className={`num w-full text-[14px] ${imported ? 'min-w-[900px]' : 'min-w-[640px]'}`}>
          <thead className="text-left text-[12px] text-ink-3">
            <tr>
              <th className="py-1 font-semibold">{t('margin.vehicle')}</th>
              <th className={th}>{t('margin.trips')}</th>
              <th className={th}>{t('margin.revenue')}</th>
              <th className={th}>{t('margin.tripCosts')}</th>
              {imported && <th className={th}>{t('ftx.margin.fuel')}</th>}
              {imported && <th className={th}>{t('ftx.margin.toll')}</th>}
              <th className={th}>{t('margin.maintenance')}</th>
              <th className={th}>{t(imported ? 'ftx.margin.after' : 'margin.afterMaintenance')}</th>
              {imported && <th className={th}>{t('ftx.margin.per100')}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {vehicles.map((v) => (
              <tr key={v.vehicleId ?? '-'}>
                <td className="py-1.5">
                  <span className="inline-flex items-center gap-1">
                    {v.vehicleId ? v.plate : t('margin.noVehicle')}
                    {v.overlap.length > 0 && (
                      <>
                        <Icon name="Warning" size={16} className="text-amber" />
                        <span className="sr-only">{t('ftx.margin.overlapIcon')}</span>
                      </>
                    )}
                  </span>
                </td>
                <td className="py-1.5 text-right">{v.trips}</td>
                <td className="py-1.5 text-right">{money(v.revenueCents, tag)}</td>
                <td className="py-1.5 text-right">{money(v.tripCostCents, tag)}</td>
                {imported && <td className="py-1.5 text-right">{money(v.fuelCardCents, tag)}</td>}
                {imported && <td className="py-1.5 text-right">{money(v.tollCents, tag)}</td>}
                <td className="py-1.5 text-right">{money(v.maintenanceCents, tag)}</td>
                <td className={`py-1.5 text-right font-semibold ${negative(v.marginCents)}`}>
                  {money(v.marginCents, tag)}
                </td>
                {imported && <td className="py-1.5 text-right">{per100(v.dieselMlPer100Km)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {overlaps.length > 0 && (
        <p role="note" className="mt-3 rounded-2xl bg-amber-soft px-4 py-3 text-[14px] text-ink">
          {t('ftx.margin.overlap', {
            plates: overlaps
              .map((v) => `${v.plate} (${v.overlap.map((k) => t(`ftx.kind.${k}`)).join(', ')})`)
              .join('; '),
          })}
        </p>
      )}
      {trailers.length > 0 && (
        <table className="num mt-4 w-full min-w-[320px] text-[14px]">
          <caption className="mb-1 text-left font-semibold">{t('margin.trailers')}</caption>
          <thead className="text-left text-[12px] text-ink-3">
            <tr>
              <th className="py-1 font-semibold">{t('margin.trailer')}</th>
              <th className={th}>{t('margin.maintenance')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {trailers.map((r) => (
              <tr key={r.trailerId}>
                <td className="py-1.5">{r.plate}</td>
                <td className="py-1.5 text-right">{money(r.maintenanceCents, tag)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
