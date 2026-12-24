import { useState } from 'react';
import { pdfUrl, useDriverMonth, useReopenMonth, type DayRow, type Totals } from '@/api/payroll';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { COMPANY_TZ } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Icon } from '@/ui/Icon';
import { Chip, Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { Adjustments } from './Adjustments';
import { hm, monthLabel, payErrorKey, shortDay, STATUS_TONE, warningKey } from './format';
import { Punches } from './Punches';
import { ReasonDialog } from './ReasonDialog';
import { Trasferte } from './Trasferte';

const COLS: { key: keyof Totals; label: MessageKey }[] = [
  { key: 'drivingMin', label: 'pay.col.driving' },
  { key: 'otherWorkMin', label: 'pay.col.other' },
  { key: 'availableMin', label: 'pay.col.available' },
  { key: 'breakMin', label: 'pay.col.break' },
  { key: 'workMin', label: 'pay.col.work' },
  { key: 'ordinaryMin', label: 'pay.col.ordinary' },
  { key: 'overtimeMin', label: 'pay.col.overtime' },
  { key: 'nightMin', label: 'pay.col.night' },
  { key: 'holidayMin', label: 'pay.col.holiday' },
];
/** Отсъствието (инв. 92) — само времето; видът е в панела „Assenze“ за тези, които го виждат. */
const ABSENCE_COL: { key: keyof Totals; label: MessageKey } = {
  key: 'absenceMin',
  label: 'pay.col.absence',
};

const hasData = (d: DayRow): boolean =>
  d.workMin !== 0 ||
  d.availableMin !== 0 ||
  d.breakMin !== 0 ||
  d.absenceMin !== 0 ||
  d.warnings.length > 0;

/** Месецът на един шофьор (SPEC инв. 91): дните, отметките, поправките, потвърждението и PDF-ът. */
export function DriverMonthDialog({
  driverId,
  month,
  onClose,
}: {
  driverId: string | null;
  month: string;
  onClose: () => void;
}) {
  const { t, tag } = useI18n();
  const me = useSession();
  const q = useDriverMonth(driverId, month);
  const reopen = useReopenMonth();
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<MessageKey | null>(null);
  const dm = q.data;
  const cols = me.payroll?.absences ? [...COLS, ABSENCE_COL] : COLS;
  const at = (iso: string) => new Date(iso).toLocaleString(tag, { timeZone: COMPANY_TZ });
  const name = dm ? `${dm.driver.lastName} ${dm.driver.firstName}` : '';
  const editable = Boolean(dm && dm.status === 'OPEN' && can(me, 'MANAGER'));
  const owner = me.role === 'OWNER' && !me.support;
  const last = dm?.closes[dm.closes.length - 1];
  const otherWeeks = (dm?.result?.weeks ?? []).filter((w) => w.otherMin > 0);
  const say = (code: string) => {
    const k = warningKey(code);
    return k ? t(k) : code;
  };
  const monthWarnings = dm?.result
    ? [...new Set([...dm.result.warnings, ...dm.result.weeks.flatMap((w) => w.warnings)])]
    : [];

  return (
    <Dialog
      open={driverId !== null}
      title={dm ? t('pay.dm.title', { name, month: monthLabel(month, tag) }) : t('pay.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      wide
    >
      <QueryState query={q} />
      {dm && (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3 text-[13.5px]">
            <Chip tone={STATUS_TONE[dm.status]}>{t(`pay.status.${dm.status}`)}</Chip>
            {dm.driver.payrollCode && (
              <span className="text-ink-2">
                {t('pay.code')} {dm.driver.payrollCode}
              </span>
            )}
            <span className="text-ink-3">{t(`pay.emp.${dm.driver.employment}`)}</span>
            {dm.status !== 'OPEN' && (
              <a
                href={pdfUrl(dm.driver.id, month)}
                className="inline-flex items-center gap-1.5 font-semibold text-sky-ink underline underline-offset-2"
              >
                <Icon name="PictureAsPdf" size={18} />
                {t('pay.pdf')}
              </a>
            )}
            {owner && dm.status !== 'OPEN' && (
              <Button small variant="danger" icon="LockReset" onClick={() => setReopening(true)}>
                {t('pay.reopen')}
              </Button>
            )}
          </div>
          {last && (
            <p className="num text-[12px] break-all text-ink-3">
              {t('pay.version', { v: last.version, hash: last.sha256 })}
            </p>
          )}
          {dm.confirmation?.confirmedAt && (
            <Notice tone="ok">
              {t('pay.confirmed', { at: at(dm.confirmation.confirmedAt) })}{' '}
              {t(dm.confirmation.otherEmployer ? 'pay.other.yes' : 'pay.other.no')}
            </Notice>
          )}
          {otherWeeks.length > 0 && (
            <div>
              <h3 className="mb-1 font-bold">{t('pay.otherWeeks')}</h3>
              <ul className="num text-[13.5px]">
                {otherWeeks.map((w) => (
                  <li key={w.monday}>
                    {t('pay.otherWeek', { date: shortDay(w.monday, tag), hm: hm(w.otherMin) })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dm.confirmation?.disputedAt && dm.status === 'DISPUTED' && (
            <Notice tone="error">
              {t('pay.disputed', {
                at: at(dm.confirmation.disputedAt),
                note: dm.confirmation.disputeNote ?? '',
              })}
            </Notice>
          )}
          {monthWarnings.length > 0 && (
            <div>
              <h3 className="mb-1 font-bold">{t('pay.warnings')}</h3>
              <ul className="flex flex-wrap gap-2">
                {monthWarnings.map((w) => (
                  <li key={w}>
                    <Chip tone="danger">{say(w)}</Chip>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dm.result && (
            <div className="overflow-x-auto">
              <table className="num w-full text-[12.5px]">
                <thead className="text-left text-[11.5px] text-ink-3">
                  <tr>
                    <th scope="col" className="py-1 pr-2 font-semibold">
                      {t('pay.col.date')}
                    </th>
                    <th scope="col" className="py-1 pr-2 font-semibold">
                      {t('pay.col.source')}
                    </th>
                    {cols.map((c) => (
                      <th key={c.key} scope="col" className="py-1 pr-2 text-right font-semibold">
                        {t(c.label)}
                      </th>
                    ))}
                    <th scope="col" className="py-1 font-semibold">
                      {t('pay.warnings')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {dm.result.days.filter(hasData).map((d) => (
                    <tr key={d.date}>
                      <th scope="row" className="py-1 pr-2 text-left font-semibold">
                        {shortDay(d.date, tag)}
                        {d.holiday && <span className="ml-1 text-danger">F</span>}
                      </th>
                      <td className="py-1 pr-2 text-ink-2">
                        {d.source ? t(`pay.source.${d.source}`) : ''}
                      </td>
                      {cols.map((c) => (
                        <td key={c.key} className="py-1 pr-2 text-right">
                          {hm(d[c.key])}
                        </td>
                      ))}
                      <td className="py-1 text-danger">{d.warnings.map(say).join(', ')}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <th scope="row" className="py-1.5 pr-2 text-left">
                      {t('pay.col.total')}
                    </th>
                    <td />
                    {cols.map((c) => (
                      <td key={c.key} className="py-1.5 pr-2 text-right">
                        {hm(dm.result?.totals[c.key] ?? 0)}
                      </td>
                    ))}
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <Punches driverId={dm.driver.id} month={month} punches={dm.punches} editable={editable} />
          <Adjustments
            driverId={dm.driver.id}
            month={month}
            items={dm.adjustments}
            editable={editable}
          />
          {/* Командировките (инв. 93) — само на служителите, при включен модул. */}
          {me.payroll?.trasferte && dm.driver.employment === 'EMPLOYEE' && (
            <Trasferte driverId={dm.driver.id} month={month} editable={editable} />
          )}
        </div>
      )}
      <ReasonDialog
        open={reopening}
        title={t('pay.reopen')}
        text={t('pay.reopenHint')}
        action={t('pay.reopen')}
        busy={reopen.isPending}
        error={reopenError ? t(reopenError) : null}
        onClose={() => {
          setReopening(false);
          setReopenError(null);
        }}
        onConfirm={(reason) =>
          dm &&
          reopen.mutate(
            { driverId: dm.driver.id, month, reason },
            {
              onSuccess: () => setReopening(false),
              onError: (err) => setReopenError(payErrorKey(err)),
            },
          )
        }
      />
    </Dialog>
  );
}
