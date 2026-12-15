import { Link } from 'react-router';
import type { Report } from '@/api/driverReports';
import { useI18n } from '@/i18n/I18n';
import { todayIso } from '@/lib/format';
import type { FromReport } from '@/maintenance/MaintenanceDialog';
import { Icon } from '@/ui/Icon';

const link =
  'inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-[13px] font-semibold hover:bg-road';

/**
 * Етикетите на отговорите „не“ като описание на намесата (до 500 знака, като полето). Бележките на шофьора са
 * свободен текст и остават в сигнала (минимизация, чл. 5 и 25 GDPR) — записът сочи към него.
 */
const failedText = (r: Report): string =>
  (r.failedItems ?? [])
    .map((i) => i.text)
    .join('; ')
    .slice(0, 500);

/**
 * „Crea intervento“ на проверката преди тръгване (SPEC инв. 94): камионът на курса, денят на сигнала в Рим и
 * отговорите „не“ отиват в нов запис за сервиз. Сигнал с вече записана намеса води към сервиза.
 */
export function MaintenanceLink({ report }: { report: Report }) {
  const { t } = useI18n();
  if (report.kind !== 'CHECKLIST') return null;
  if (report.maintenanceId) {
    return (
      <Link to="/manutenzione" className={`${link} text-ok`}>
        <Icon name="Check" size={16} />
        {t('reports.jobDone')}
      </Link>
    );
  }
  const fromReport: FromReport = {
    reportId: report.id,
    vehicleId: report.trip.vehicle?.id ?? null,
    date: todayIso(new Date(report.reportedAt)),
    text: failedText(report),
  };
  return (
    <Link to="/manutenzione" state={{ fromReport }} className={`${link} text-ink`}>
      <Icon name="Build" size={16} />
      {t('reports.createJob')}
    </Link>
  );
}
