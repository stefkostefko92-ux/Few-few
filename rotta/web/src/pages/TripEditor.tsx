import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { useActiveAssignments } from '@/api/assignments';
import { useCustomers, useDrivers, useFleet, useSaveTrip, useTrip } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import { centsToInput, isIsoDate, parseEuroToCents, todayIso } from '@/lib/format';
import {
  draftOf,
  emptyStop,
  toInput,
  validate,
  type DraftErrors,
  type StopDraft,
} from '@/editor/model';
import { StopCard } from '@/editor/StopCard';
import { Button } from '@/ui/Button';
import { SelectField, TextArea, TextField } from '@/ui/Field';
import { Notice, PageHeader, Panel } from '@/ui/Page';

/** Нов курс или промяна: курсът и спирките му на една страница. */
export function TripEditor() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { id } = useParams();
  const [params] = useSearchParams();
  const existing = useTrip(id ?? '', Boolean(id));
  const drivers = useDrivers();
  const vehicles = useFleet('vehicles');
  const trailers = useFleet('trailers');
  const customers = useCustomers();
  const save = useSaveTrip();

  const qd = params.get('d') ?? '';
  const [date, setDate] = useState(isIsoDate(qd) ? qd : todayIso());
  const [reference, setReference] = useState('');
  const [driverId, setDriverId] = useState(params.get('driver') ?? '');
  const [vehicleId, setVehicleId] = useState('');
  const [autoVehicle, setAutoVehicle] = useState(false);
  const [trailerId, setTrailerId] = useState('');
  const [notes, setNotes] = useState('');
  const [billTo, setBillTo] = useState('');
  const [price, setPrice] = useState('');
  const assigned = useActiveAssignments(isIsoDate(date) ? date : todayIso());
  const [stops, setStops] = useState<StopDraft[]>(() =>
    id ? [] : [emptyStop('PICKUP'), emptyStop('DELIVERY')],
  );
  const [errors, setErrors] = useState<Record<string, DraftErrors>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!id);

  useEffect(() => {
    const trip = existing.data;
    if (!id || !trip || loaded) return;
    setDate(trip.date.slice(0, 10));
    setReference(trip.reference ?? '');
    setDriverId(trip.driverId ?? '');
    setVehicleId(trip.vehicleId ?? '');
    setTrailerId(trip.trailerId ?? '');
    setNotes(trip.notes ?? '');
    setBillTo(trip.customerId ?? '');
    setPrice(centsToInput(trip.priceCents ?? null));
    setStops(trip.stops.map(draftOf));
    setLoaded(true);
  }, [id, existing.data, loaded]);

  const update = (key: string, d: StopDraft) =>
    setStops((all) => all.map((s) => (s.key === key ? d : s)));
  const move = (i: number, dir: -1 | 1) =>
    setStops((all) => {
      const next = [...all];
      const j = i + dir;
      if (j < 0 || j >= next.length) return all;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    const errs: Record<string, DraftErrors> = {};
    for (const s of stops) if (!s.locked) errs[s.key] = validate(s);
    setErrors(errs);
    const priceCents = price.trim() ? parseEuroToCents(price) : null;
    if (
      Object.values(errs).some((x) => Object.keys(x).length) ||
      (price.trim() && priceCents === null)
    ) {
      setFailure(t('error.validation'));
      return;
    }
    try {
      const saved = await save.mutateAsync({
        ...(id ? { id } : {}),
        trip: {
          date,
          reference: reference.trim() || null,
          driverId: driverId || null,
          vehicleId: vehicleId || null,
          trailerId: trailerId || null,
          notes: notes.trim() || null,
          customerId: billTo || null,
          priceCents,
        },
        // Редът е позицията в целия списък, заедно с приключените спирки (инв. 55).
        stops: stops.flatMap((s, i) => (s.locked ? [] : [toInput(s, date, i + 1)])),
      });
      void nav(`/viaggi/${saved}`);
    } catch (err) {
      setFailure(
        err instanceof ApiError && err.status === 403 ? t('error.forbidden') : t('error.generic'),
      );
    }
  }

  if (id && !loaded) return <p className="text-ink-3">{t('common.loading')}</p>;

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader title={id ? t('editor.editTitle') : t('editor.newTitle')}>
        <Button variant="ghost" onClick={() => nav(-1)}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" icon="Check" disabled={save.isPending}>
          {t('editor.save')}
        </Button>
      </PageHeader>
      {failure && (
        <div className="mb-4">
          <Notice tone="error">{failure}</Notice>
        </div>
      )}
      <Panel className="mb-6 p-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <TextField
            label={t('editor.date')}
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <TextField
            label={t('editor.reference')}
            value={reference}
            maxLength={64}
            onChange={(e) => setReference(e.target.value)}
          />
          <SelectField
            label={t('editor.driver')}
            value={driverId}
            onChange={(e) => {
              const next = e.target.value;
              setDriverId(next);
              // Камионът на шофьора за деня се попълва сам, ако още не е избран (SPEC инв. 77).
              const own = (assigned.data ?? []).find((a) => a.driverId === next);
              if (own && !vehicleId) {
                setVehicleId(own.vehicleId);
                setAutoVehicle(true);
              }
            }}
          >
            <option value="">{t('board.noDriver')}</option>
            {(drivers.data ?? [])
              .filter((d) => d.active)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.firstName} {d.lastName}
                </option>
              ))}
          </SelectField>
          <SelectField
            label={t('editor.vehicle')}
            value={vehicleId}
            hint={autoVehicle ? t('editor.vehicleAuto') : undefined}
            onChange={(e) => (setVehicleId(e.target.value), setAutoVehicle(false))}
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
            value={trailerId}
            onChange={(e) => setTrailerId(e.target.value)}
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
            value={billTo}
            onChange={(e) => setBillTo(e.target.value)}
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
            className="num"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <TextArea
            label={t('editor.notes')}
            className="md:col-span-5"
            value={notes}
            maxLength={1000}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
      </Panel>
      <h2 className="mb-3 text-xl font-bold">{t('editor.stops')}</h2>
      {stops.length === 0 && <p className="mb-3 text-ink-3">{t('editor.noStops')}</p>}
      <div className="flex flex-col gap-3">
        {stops.map((s, i) => (
          <StopCard
            key={s.key}
            index={i}
            count={stops.length}
            draft={s}
            errors={errors[s.key] ?? {}}
            customers={customers.data ?? []}
            onChange={(d) => update(s.key, d)}
            onMove={(dir) => move(i, dir)}
            onRemove={() => setStops((all) => all.filter((x) => x.key !== s.key))}
          />
        ))}
      </div>
      <Button className="mt-4" icon="Add" onClick={() => setStops((all) => [...all, emptyStop()])}>
        {t('editor.addStop')}
      </Button>
    </form>
  );
}
