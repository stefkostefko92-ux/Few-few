import { useState } from 'react';
import { exportUrl, useCloseMonth, usePayrollMonth } from '@/api/payroll';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel } from '@/lib/format';
import { Button, IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Empty, Notice, PageHeader, Panel } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { CloseMonthDialog } from '@/payroll/CloseMonthDialog';
import { DriverMonthDialog } from '@/payroll/DriverMonth';
import { currentMonth, shiftMonth } from '@/lib/format';
import { monthLabel, payErrorKey } from '@/payroll/format';
import { Absences } from '@/payroll/Absences';
import { PayrollGrid, SourceLegend } from '@/payroll/Grid';
import { Matricole } from '@/payroll/Matricole';

const LINK =
  'inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-panel px-4 font-semibold hover:border-ink-3';

/**
 * Presenze (SPEC инв. 91): часовете на шофьорите по дни, затварянето на месеца и файловете за консултанта по
 * заплатите. Сметката е на сървъра; уебът показва и праща поправки с причина.
 */
export function Presenze() {
  const { t, tag } = useI18n();
  const me = useSession();
  const enabled = Boolean(me.company && me.payroll?.enabled);
  const absences = enabled && Boolean(me.payroll?.absences);
  const [month, setMonth] = useState(() => currentMonth());
  const grid = usePayrollMonth(month, enabled);
  const close = useCloseMonth();
  const [open, setOpen] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<MessageKey | null>(null);
  const [closed, setClosed] = useState<number | null>(null);
  const admin = can(me, 'ADMIN');
  const thisMonth = currentMonth();

  if (!enabled) {
    return (
      <>
        <PageHeader title={t('pay.title')} />
        <Notice>{t('pay.off')}</Notice>
      </>
    );
  }

  const g = grid.data;
  const employees = (g?.drivers ?? []).filter((d) => d.employment === 'EMPLOYEE');
  const openRows = employees.filter((d) => d.status === 'OPEN');
  const openEmployees = openRows.length > 0;
  // Файловете за консултанта — само когато месецът е затворен за всички служители (иначе сървърът дава 409).
  const exportable = employees.length > 0 && !openEmployees;
  const go = (by: number) => {
    setMonth((m) => shiftMonth(m, by));
    setClosed(null);
  };

  return (
    <>
      <PageHeader title={t('pay.title')}>
        <div className="flex items-center gap-1">
          <IconButton icon="ChevronLeft" label={t('pay.prev')} onClick={() => go(-1)} />
          <span
            className="min-w-40 text-center text-[15px] font-bold capitalize"
            aria-live="polite"
          >
            {monthLabel(month, tag)}
          </span>
          <IconButton
            icon="ChevronRight"
            label={t('pay.next')}
            onClick={() => month < thisMonth && go(1)}
          />
        </div>
        {exportable && (
          <>
            <a href={exportUrl(month, 'csv')} className={LINK}>
              <Icon name="Download" size={18} />
              {t('pay.csv')}
            </a>
            <a href={exportUrl(month, 'xlsx')} className={LINK}>
              <Icon name="Download" size={18} />
              {t('pay.xlsx')}
            </a>
          </>
        )}
        {admin && g?.closable && openEmployees && (
          <Button variant="primary" icon="Lock" onClick={() => setClosing(true)}>
            {t('pay.close')}
          </Button>
        )}
      </PageHeader>
      {/* Until the month arrives only a placeholder of the grid's height: the reminder, the notes and the panels
          below appear in one frame with it, instead of pushing each other down (CLS). */}
      {!g ? (
        <Panel className="min-h-96 p-4">
          <QueryState query={grid} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-6">
          {g.closable && openEmployees && (
            <Notice tone="error">
              {t('pay.remind', {
                month: monthLabel(month, tag),
                date: dayLabel(g.closeBy, tag, { weekday: undefined, year: 'numeric' }),
              })}
            </Notice>
          )}
          {closed !== null && <Notice tone="ok">{t('pay.closed', { n: closed })}</Notice>}
          {!exportable && <p className="text-[13px] text-ink-3">{t('pay.exportBlocked')}</p>}
          <Panel className="p-4">
            <div className="mb-3">
              <SourceLegend absences={absences} />
            </div>
            <QueryState query={grid} />
            {g.drivers.length === 0 && <Empty icon="Group" text={t('pay.none')} />}
            {g.drivers.length > 0 && <PayrollGrid grid={g} onOpen={(row) => setOpen(row.id)} />}
          </Panel>
          <p className="text-[13px] text-ink-3">{t('pay.disclaimer')}</p>
          {absences && (
            <Panel className="p-6">
              <Absences month={month} drivers={g.drivers} />
            </Panel>
          )}
          <Panel className="p-6">
            <h2 className="mb-2 text-lg font-bold">{t('pay.drivers.title')}</h2>
            <Matricole />
          </Panel>
        </div>
      )}
      <DriverMonthDialog driverId={open} month={month} onClose={() => setOpen(null)} />
      <CloseMonthDialog
        open={closing}
        title={t('pay.closeTitle', { month: monthLabel(month, tag) })}
        rows={openRows}
        busy={close.isPending}
        error={closeError ? t(closeError) : null}
        onClose={() => {
          setClosing(false);
          setCloseError(null);
        }}
        onConfirm={() =>
          close.mutate(month, {
            onSuccess: (r) => {
              setClosing(false);
              setClosed(r.closed);
            },
            onError: (err) => setCloseError(payErrorKey(err)),
          })
        }
      />
    </>
  );
}
