import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useIdParam } from '@/app/params';
import { ApiError } from '@/api/client';
import { useDepot } from '@/api/depot';
import { errorKey } from '@/api/errors';
import { useCustomers, useTrip } from '@/api/queries';
import { useSaveTrip } from '@/api/trip-save';
import type { TripCommessa, TripDetail } from '@/api/schemas';
import { commessaError } from '@/commesse/form';
import { prefillOf } from '@/commesse/view';
import { CommesseSection, type Priced } from '@/editor/CommesseSection';
import {
  draftOf,
  emptyStop,
  isCargo,
  mergeStops,
  reorderStops,
  toInput,
  validate,
  type DraftErrors,
  type StopDraft,
} from '@/editor/model';
import { OptimizePanel } from '@/editor/OptimizePanel';
import { ReturnRow } from '@/editor/ReturnRow';
import { StopCard } from '@/editor/StopCard';
import { TripFields, type TripHead } from '@/editor/TripFields';
import { useI18n } from '@/i18n/I18n';
import {
  centsToInput,
  clockOf,
  isIsoDate,
  minuteOf,
  parseEuroToCents,
  todayIso,
} from '@/lib/format';
import { Button } from '@/ui/Button';
import { Notice, PageHeader } from '@/ui/Page';

/** Само безопасни знаци в адреса; дали са истински commesse, проверява сървърът. */
const ID = /^[A-Za-z0-9-]{1,64}$/;

/** Commesse от адреса (`?commesse=a,b` от страницата Commesse): до 50 различни. */
function commesseParam(raw: string | null): string[] {
  const ids = (raw ?? '').split(',').filter((x) => ID.test(x));
  return [...new Set(ids)].slice(0, 50);
}

/** Нов курс или промяна: курсът, commesse в него и спирките му на една страница. */
export function TripEditor() {
  const { t } = useI18n();
  const nav = useNavigate();
  const { id: param, invalid } = useIdParam('id');
  const id = param ?? undefined;
  const [params] = useSearchParams();
  const existing = useTrip(id ?? '', Boolean(id));
  const customers = useCustomers();
  const save = useSaveTrip();
  const depot = useDepot();

  const qd = params.get('d') ?? '';
  const [head, setHead] = useState<TripHead>(() => ({
    date: isIsoDate(qd) ? qd : todayIso(),
    start: minuteOf(params.get('t') ?? '') === null ? '' : (params.get('t') ?? ''),
    reference: '',
    driverId: params.get('driver') ?? '',
    vehicleId: '',
    autoVehicle: false,
    trailerId: '',
    notes: '',
    billTo: '',
    price: '',
  }));
  const [commessaIds, setCommessaIds] = useState<string[]>(() =>
    id ? [] : commesseParam(params.get('commesse')),
  );
  const [linked, setLinked] = useState<readonly TripCommessa[]>([]);
  const [prefilled, setPrefilled] = useState(false);
  const [stops, setStops] = useState<StopDraft[]>(() =>
    id || commessaIds.length ? [] : [emptyStop('PICKUP'), emptyStop('DELIVERY')],
  );
  const [errors, setErrors] = useState<Record<string, DraftErrors>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [headErrors, setHeadErrors] = useState<{ date?: string; price?: string }>({});
  const [loaded, setLoaded] = useState(!id);
  // „Rientro in sede“ (инв. 89): `null` — офисът не го е пипал, важи записаното или настройката на фирмата.
  const [returnOn, setReturnOn] = useState<boolean | null>(null);

  useEffect(() => {
    const trip = existing.data;
    if (!id || !trip || loaded) return;
    setHead({
      date: trip.date.slice(0, 10),
      start: trip.startMinute == null ? '' : clockOf(trip.startMinute),
      reference: trip.reference ?? '',
      driverId: trip.driverId ?? '',
      vehicleId: trip.vehicleId ?? '',
      autoVehicle: false,
      trailerId: trip.trailerId ?? '',
      notes: trip.notes ?? '',
      billTo: trip.customerId ?? '',
      price: centsToInput(trip.priceCents ?? null),
    });
    setStops(trip.stops.filter(isCargo).map(draftOf));
    setLinked(trip.commesse ?? []);
    setLoaded(true);
  }, [id, existing.data, loaded]);

  // Възложителят и цената от commesse — само в празни полета; офисът може да ги смени (SPEC инв. 84).
  const headRef = useRef(head);
  headRef.current = head;
  const onPicked = useCallback((list: Priced[]) => {
    const p = prefillOf(list);
    const h = headRef.current;
    const billTo = !h.billTo && p.customerId ? p.customerId : h.billTo;
    const price = !h.price.trim() && p.priceCents !== null ? centsToInput(p.priceCents) : h.price;
    if (billTo === h.billTo && price === h.price) return;
    setHead({ ...h, billTo, price });
    setPrefilled(true);
  }, []);
  const onTripChanged = useCallback((trip: TripDetail) => {
    setLinked(trip.commesse ?? []);
    setStops((all) => mergeStops(all, trip.stops));
  }, []);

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

  const savedReturn = existing.data?.stops.find((s) => s.kind === 'RETURN');
  const autoReturn = Boolean(depot.data?.autoReturn && depot.data.address);
  const returnBefore = id ? savedReturn !== undefined : autoReturn;
  const wantReturn = returnOn ?? returnBefore;
  // Нов курс: изрично „да“ или „не“, щом настройката е прочетена (иначе решава сървърът по нея).
  // Съществуващ: само при промяна — затворената спирка и чуждите промени не се пипат.
  const returnField = id
    ? wantReturn === returnBefore
      ? {}
      : { returnToBase: wantReturn }
    : depot.data
      ? { returnToBase: wantReturn }
      : {};

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    const errs: Record<string, DraftErrors> = {};
    for (const s of stops) if (!s.locked) errs[s.key] = validate(s);
    setErrors(errs);
    const priceCents = head.price.trim() ? parseEuroToCents(head.price) : null;
    const he = {
      ...(isIsoDate(head.date) ? {} : { date: t('editor.err.date') }),
      ...(head.price.trim() && priceCents === null ? { price: t('editor.err.price') } : {}),
    };
    setHeadErrors(he);
    if (Object.values(errs).some((x) => Object.keys(x).length) || Object.keys(he).length) {
      setFailure(t('error.validation'));
      return;
    }
    try {
      const saved = await save.mutateAsync({
        ...(id ? { id } : {}),
        trip: {
          date: head.date,
          startMinute: minuteOf(head.start),
          reference: head.reference.trim() || null,
          driverId: head.driverId || null,
          vehicleId: head.vehicleId || null,
          trailerId: head.trailerId || null,
          notes: head.notes.trim() || null,
          customerId: head.billTo || null,
          priceCents,
          ...returnField,
        },
        // Редът е позицията в целия списък, заедно с приключените спирки (инв. 55).
        stops: stops.flatMap((s, i) => (s.locked ? [] : [toInput(s, head.date, i + 1)])),
        ...(id ? {} : { commessaIds }),
      });
      void nav(`/viaggi/${saved}`);
    } catch (err) {
      setFailure(
        err instanceof ApiError && err.code === 'TRIP_STARTED'
          ? t('editor.err.tripStarted')
          : err instanceof ApiError && err.code === 'TRIP_CLOSED'
            ? t('editor.return.tripClosed')
            : commessaError(err, t),
      );
    }
  }

  if (invalid) return <Notice tone="error">{t('error.notFound')}</Notice>;
  if (id && existing.isError) return <Notice tone="error">{t(errorKey(existing.error))}</Notice>;
  if (id && !loaded) {
    return (
      <p role="status" className="text-ink-3">
        {t('common.loading')}
      </p>
    );
  }
  const started = Boolean(id) && Boolean(existing.data) && existing.data?.status !== 'PLANNED';
  const closed = existing.data?.status === 'COMPLETED' || existing.data?.status === 'CANCELLED';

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
      <TripFields
        head={head}
        onChange={setHead}
        prefilled={prefilled}
        started={started}
        errors={headErrors}
      />
      <CommesseSection
        {...(id ? { tripId: id } : {})}
        locked={started}
        selectedIds={commessaIds}
        linked={linked}
        onSelect={setCommessaIds}
        onTripChanged={onTripChanged}
        onPicked={onPicked}
      />
      <h2 className="mb-3 text-xl font-bold">{t('editor.stops')}</h2>
      {/* Курс в ход също се пренарежда: прозорците се смятат от сега (инв. 99). */}
      {id && !closed && (
        <OptimizePanel
          tripId={id}
          stops={stops}
          onApply={(order) => setStops((all) => reorderStops(all, order))}
        />
      )}
      {stops.length === 0 && !commessaIds.length && (
        <p className="mb-3 text-ink-3">{t('editor.noStops')}</p>
      )}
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
      {!depot.isPending && (
        <ReturnRow
          depot={depot.data ?? null}
          saved={savedReturn}
          tripClosed={closed}
          on={wantReturn}
          onChange={setReturnOn}
        />
      )}
    </form>
  );
}
