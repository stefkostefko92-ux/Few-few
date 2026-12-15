import { useActiveAssignments } from '@/api/assignments';
import { useCustomers, useDrivers, useFleet } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import { isIsoDate, todayIso } from '@/lib/format';
import { SelectField, TextArea, TextField } from '@/ui/Field';
import { Panel } from '@/ui/Page';

/** Полетата на курса в редактора: денят, шофьорът и камионът му, възложителят и цената. */
export interface TripHead {
  date: string;
  /** Часът на тръгване по план, `HH:MM` или празно (SPEC инв. 85). */
  start: string;
  reference: string;
  driverId: string;
  vehicleId: string;
  /** Камионът е попълнен сам от разпределението (SPEC инв. 77). */
  autoVehicle: boolean;
  trailerId: string;
  notes: string;
  billTo: string;
  price: string;
}

export function TripFields({
  head,
  onChange,
  prefilled,
  started = false,
  errors = {},
}: {
  head: TripHead;
  onChange: (next: TripHead) => void;
  /** Възложителят и цената са предложени от commesse (SPEC инв. 84). */
  prefilled: boolean;
  /** Тръгнал курс: денят и шофьорът вече не се сменят (сървърът връща TRIP_STARTED). */
  started?: boolean;
  errors?: { date?: string | null; price?: string | null };
}) {
  const { t } = useI18n();
  const drivers = useDrivers();
  const vehicles = useFleet('vehicles');
  const trailers = useFleet('trailers');
  const customers = useCustomers();
  const assigned = useActiveAssignments(isIsoDate(head.date) ? head.date : todayIso());
  const set = <K extends keyof TripHead>(k: K, v: TripHead[K]) => onChange({ ...head, [k]: v });

  return (
    <Panel className="mb-6 p-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
        <TextField
          label={t('editor.date')}
          type="date"
          required
          disabled={started}
          hint={started ? t('editor.startedLock') : undefined}
          error={errors.date}
          value={head.date}
          onChange={(e) => set('date', e.target.value)}
        />
        <TextField
          label={t('editor.start')}
          type="time"
          step={60}
          value={head.start}
          onChange={(e) => set('start', e.target.value)}
        />
        <TextField
          label={t('editor.reference')}
          value={head.reference}
          maxLength={64}
          onChange={(e) => set('reference', e.target.value)}
        />
        <SelectField
          label={t('editor.driver')}
          disabled={started}
          value={head.driverId}
          onChange={(e) => {
            const next = e.target.value;
            // Камионът на шофьора за деня се попълва сам, ако още не е избран (SPEC инв. 77).
            const own = (assigned.data ?? []).find((a) => a.driverId === next);
            onChange(
              own && !head.vehicleId
                ? { ...head, driverId: next, vehicleId: own.vehicleId, autoVehicle: true }
                : { ...head, driverId: next },
            );
          }}
        >
          <option value="">{t('board.noDriver')}</option>
          {(drivers.data ?? [])
            // A trip of a driver deactivated since then still shows that driver, not "no driver".
            .filter((d) => d.active || d.id === head.driverId)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.firstName} {d.lastName}
              </option>
            ))}
        </SelectField>
        <SelectField
          label={t('editor.vehicle')}
          value={head.vehicleId}
          hint={head.autoVehicle ? t('editor.vehicleAuto') : undefined}
          onChange={(e) => onChange({ ...head, vehicleId: e.target.value, autoVehicle: false })}
        >
          <option value="">{t('common.none')}</option>
          {(vehicles.data ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('editor.trailer')}
          value={head.trailerId}
          onChange={(e) => set('trailerId', e.target.value)}
        >
          <option value="">{t('common.none')}</option>
          {(trailers.data ?? []).map((v) => (
            <option key={v.id} value={v.id}>
              {v.plate}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t('editor.billTo')}
          className="md:col-span-2"
          value={head.billTo}
          hint={prefilled ? t('cm.prefilled') : undefined}
          onChange={(e) => set('billTo', e.target.value)}
        >
          <option value="">{t('common.none')}</option>
          {(customers.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('editor.price')}
          inputMode="decimal"
          maxLength={14}
          className="num"
          error={errors.price}
          value={head.price}
          onChange={(e) => set('price', e.target.value)}
        />
        <TextArea
          label={t('editor.notes')}
          className="md:col-span-5"
          value={head.notes}
          maxLength={1000}
          onChange={(e) => set('notes', e.target.value)}
        />
      </div>
    </Panel>
  );
}
