import { useState } from 'react';
import {
  EMPLOYMENTS,
  useSavePayrollDriver,
  usePayrollDrivers,
  type PayrollDriver,
} from '@/api/payroll';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';
import { QueryState } from '@/ui/QueryState';
import { payErrorKey } from './format';

const INPUT =
  'h-9 rounded-xl border border-line-strong bg-panel px-3 text-[13px] focus:border-sky-ink focus:outline-none';

/** Ред за един шофьор: ADMIN сменя номера и вида на заетостта; другите само четат. */
function DriverRow({ d, editable }: { d: PayrollDriver; editable: boolean }) {
  const { t } = useI18n();
  const save = useSavePayrollDriver();
  const [code, setCode] = useState(d.payrollCode ?? '');
  const [employment, setEmployment] = useState(d.employment);
  const [error, setError] = useState<MessageKey | null>(null);
  const name = `${d.lastName} ${d.firstName}`;
  const changed = code.trim() !== (d.payrollCode ?? '') || employment !== d.employment;
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <span className={`min-w-[180px] flex-1 font-semibold ${d.active ? '' : 'text-ink-3'}`}>
        {name}
      </span>
      <span className="min-w-[200px] text-[12.5px] text-ink-3">
        {t(d.infoAcknowledged ? 'pay.info.yes' : 'pay.info.no')}
      </span>
      {editable ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            save.mutate(
              { id: d.id, payrollCode: code.trim() || null, employment },
              { onError: (err) => setError(payErrorKey(err)) },
            );
          }}
        >
          <input
            aria-label={`${t('pay.code')} — ${name}`}
            className={`${INPUT} w-32`}
            maxLength={20}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <select
            aria-label={`${t('pay.employment')} — ${name}`}
            className={INPUT}
            value={employment}
            onChange={(e) => {
              const v = EMPLOYMENTS.find((x) => x === e.target.value);
              if (v) setEmployment(v);
            }}
          >
            {EMPLOYMENTS.map((x) => (
              <option key={x} value={x}>
                {t(`pay.emp.${x}`)}
              </option>
            ))}
          </select>
          <Button small type="submit" disabled={!changed || save.isPending}>
            {t('pay.save')}
          </Button>
        </form>
      ) : (
        <span className="text-[13px] text-ink-2">
          {d.payrollCode ?? '—'} · {t(`pay.emp.${d.employment}`)}
        </span>
      )}
      {error && (
        <div className="w-full">
          <Notice tone="error">{t(error)}</Notice>
        </div>
      )}
    </li>
  );
}

/** Номерата при консултанта и видът на заетостта (SPEC инв. 91): във файловете влизат само служителите. */
export function Matricole() {
  const { t } = useI18n();
  const me = useSession();
  const drivers = usePayrollDrivers();
  const editable = can(me, 'ADMIN');
  return (
    <>
      <p className="mb-3 text-[13px] text-ink-3">{t('pay.drivers.hint')}</p>
      <QueryState query={drivers} />
      <ul className="divide-y divide-line">
        {(drivers.data ?? []).map((d) => (
          // Ключът с данните: след запис редът тръгва наново от отговора на сървъра.
          <DriverRow
            key={`${d.id}:${d.payrollCode ?? ''}:${d.employment}`}
            d={d}
            editable={editable}
          />
        ))}
      </ul>
    </>
  );
}
