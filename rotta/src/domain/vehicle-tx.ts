import { createHash } from 'node:crypto';
import { MAX_COLUMNS, csvDate, csvDecimal, type ImportError } from './csv-import.js';
import { decimalStyle, litresOf, secondsOf } from './vehicle-tx-values.js';
import { romeInstant } from './month.js';
import {
  detectTxColumns,
  normPlate,
  productOf,
  type FuelProduct,
  type TxKind,
} from './vehicle-tx-fields.js';

/**
 * Вносът от картите за гориво и пътните такси (SPEC инв. 103). Чиста логика: познава колоните по заглавието,
 * подготвя стойностите (литри в милилитри, суми в цели центове, час в Рим), намира грешките по ред и дава
 * отпечатък на всеки ред, за да не се внесе два пъти. Колоните за шофьора не се четат; от картата — 4 цифри.
 */

export {
  FUEL_PRODUCTS,
  TX_KINDS,
  detectTxColumns,
  normPlate,
  productOf,
  txColumnsFromParam,
  txFields,
  type FuelProduct,
  type TxKind,
} from './vehicle-tx-fields.js';

export const TX_MAX_ROWS = 5000;
/** Таванът на сума на ред: 50 000 € (като разходите по курс, инв. 72; CHECK в базата). */
export const TX_MAX_CENTS = 5_000_000;
/** Литрите на едно зареждане: 0,001–2000. */
export const TX_MAX_ML = 2_000_000;

export interface TxContext {
  /** Камионите на фирмата по `normPlate`. */
  vehicles: ReadonlyMap<string, { id: string; plate: string }>;
  /** Днешният ден в Рим: по-късна транзакция е грешка. */
  today: string;
}

export interface TxRecord {
  line: number;
  kind: TxKind;
  vehicleId: string;
  at: Date;
  day: string;
  ml: number | null;
  product: FuelProduct | null;
  netCents: number;
  vatCents: number | null;
  country: string | null;
  station: string | null;
  cardLast4: string | null;
  docNumber: string | null;
  entry: string | null;
  exit: string | null;
  tollClass: string | null;
  fingerprint: string;
}

export interface TxMapping {
  columns: { header: string; field: string | null }[];
  records: TxRecord[];
  errors: ImportError[];
}

/** Транзакцията се пази до края на петата година след своята (SPEC инв. 103). */
export const txPurgeAt = (day: string): Date =>
  new Date(Date.UTC(Number(day.slice(0, 4)) + 6, 0, 1));

/** Най-ранният ден за внос: по-стара транзакция вече е след срока си и би се изтрила веднага. */
export const txMinDay = (today: string): string => `${Number(today.slice(0, 4)) - 5}-01-01`;

const COUNTRY_ALIASES: Record<string, string> = { ITA: 'IT', ITALIA: 'IT', ITALY: 'IT' };
const LIMITS: Record<string, number> = {
  impianto: 120,
  documento: 60,
  entrata: 80,
  uscita: 80,
  classe: 10,
};

export const fingerprintOf = (
  r: Pick<
    TxRecord,
    'kind' | 'vehicleId' | 'at' | 'ml' | 'netCents' | 'docNumber' | 'station' | 'entry' | 'exit'
  >,
): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        r.kind,
        r.vehicleId,
        r.at.toISOString(),
        r.ml,
        r.netCents,
        r.docNumber,
        r.station,
        r.entry,
        r.exit,
      ]),
    )
    .digest('hex');

/**
 * Редовете на файла → транзакции, готови за базата, и грешките по ред (заглавието е ред 1). `lines` — физическият
 * ред на всеки от `rows` (parseCsvLines).
 */
export function mapTxRows(
  kind: TxKind,
  rows: readonly (readonly string[])[],
  ctx: TxContext,
  override?: readonly (string | null)[],
  lines?: readonly number[],
): TxMapping {
  const [header, ...data] = rows;
  if (!header || data.length === 0) {
    return { columns: [], records: [], errors: [{ line: 0, field: '', code: 'EMPTY' }] };
  }
  if (header.length > MAX_COLUMNS) {
    return { columns: [], records: [], errors: [{ line: 1, field: '', code: 'TOO_MANY_COLUMNS' }] };
  }
  const fields = override ? [...override] : detectTxColumns(kind, header);
  const columns = header.map((h, i) => ({ header: h.trim(), field: fields[i] ?? null }));
  const has = (f: string) => fields.includes(f);
  const required = ['data', 'targa', ...(kind === 'FUEL' ? ['prodotto', 'litri'] : [])];
  const missing = required.filter((f) => !has(f));
  // Без колона без ДДС: само сума с ДДС и ДДС заедно; ставката не се гадае.
  if (!has('netto') && !(has('lordo') && has('iva'))) missing.push('netto');
  if (missing.length) {
    return {
      columns,
      records: [],
      errors: missing.map((field) => ({ line: 0, field, code: 'MISSING_COLUMN' })),
    };
  }
  if (data.length > TX_MAX_ROWS) {
    return { columns, records: [], errors: [{ line: 0, field: '', code: 'TOO_MANY_ROWS' }] };
  }

  const index = new Map<string, number>();
  fields.forEach((f, i) => {
    if (f) index.set(f, i);
  });
  const errors: ImportError[] = [];
  const records: TxRecord[] = [];
  const seen = new Set<string>();
  const style = decimalStyle(data, index);
  const minDay = txMinDay(ctx.today);
  data.forEach((cells, i) => {
    const line = lines?.[i + 1] ?? i + 2;
    const get = (f: string): string => {
      const at = index.get(f);
      return at === undefined ? '' : (cells[at] ?? '').trim();
    };
    const before = errors.length;
    const err = (field: string, code: string) => errors.push({ line, field, code });
    const text = (f: string): string | null => {
      const v = get(f);
      if (!v) return null;
      if (v.length > (LIMITS[f] ?? Infinity)) err(f, 'INVALID');
      return v;
    };
    const cents = (f: string): number | null => {
      const v = csvDecimal(get(f), 2);
      if (v === null || v > TX_MAX_CENTS) {
        err(f, 'INVALID');
        return null;
      }
      return v;
    };

    // Денят и часът: колона „data“ (може и с час), иначе „ora“. Без час — полунощ, но само с номер на документа:
    // иначе два еднакви реда в един ден (същите литри и сума) не се различават и вторият би се загубил.
    const [datePart = '', inlineTime] = get('data').split(/[ T]+/, 2);
    const day = datePart ? csvDate(datePart) : null;
    if (!get('data')) err('data', 'REQUIRED');
    else if (!day || day > ctx.today || day < minDay) err('data', 'INVALID');
    const timeText = inlineTime ?? get('ora');
    const seconds = timeText ? secondsOf(timeText) : 0;
    if (seconds === null) err(inlineTime === undefined ? 'ora' : 'data', 'INVALID');
    else if (day && !timeText && !get('documento')) err('ora', 'REQUIRED');

    const plate = get('targa');
    const vehicle = plate ? ctx.vehicles.get(normPlate(plate)) : undefined;
    if (!plate) err('targa', 'REQUIRED');
    else if (!vehicle) err('targa', 'UNKNOWN_VEHICLE');

    let product: FuelProduct | null = null;
    let ml: number | null = null;
    if (kind === 'FUEL') {
      if (!get('prodotto')) err('prodotto', 'REQUIRED');
      else product = productOf(get('prodotto'));
      if (!get('litri')) err('litri', 'REQUIRED');
      else {
        ml = litresOf(get('litri'), style);
        if (ml === null || ml < 1 || ml > TX_MAX_ML) err('litri', 'INVALID');
      }
    }

    let netCents: number | null = null;
    let vatCents: number | null = null;
    if (has('netto')) {
      if (!get('netto')) err('netto', 'REQUIRED');
      else netCents = cents('netto');
      if (get('iva')) vatCents = cents('iva');
    } else {
      if (!get('lordo')) err('lordo', 'REQUIRED');
      if (!get('iva')) err('iva', 'REQUIRED');
      const gross = get('lordo') ? cents('lordo') : null;
      vatCents = get('iva') ? cents('iva') : null;
      if (gross !== null && vatCents !== null) {
        if (gross < vatCents) err('netto', 'INVALID');
        else netCents = gross - vatCents;
      }
    }

    let country: string | null = null;
    if (kind === 'FUEL' && get('paese')) {
      const c = get('paese').toUpperCase();
      country = COUNTRY_ALIASES[c] ?? (/^[A-Z]{2}$/.test(c) ? c : null);
      if (!country) err('paese', 'INVALID');
    }
    const station = kind === 'FUEL' ? text('impianto') : null;
    const docNumber = text('documento');
    const entry = kind === 'TOLL' ? text('entrata') : null;
    const exit = kind === 'TOLL' ? text('uscita') : null;
    const tollClass = kind === 'TOLL' ? text('classe') : null;
    const digits = kind === 'FUEL' ? get('carta').replace(/\D/g, '') : '';
    const cardLast4 = digits.length >= 4 ? digits.slice(-4) : null;

    if (errors.length > before || !day || seconds === null || !vehicle || netCents === null) return;
    // Стенният час в Рим и в дните със смяна на часа; секундите — отгоре.
    const at = new Date(
      romeInstant(day, Math.floor(seconds / 60)).getTime() + (seconds % 60) * 1000,
    );
    const base = { kind, vehicleId: vehicle.id, at, ml, netCents, docNumber, station, entry, exit };
    const fingerprint = fingerprintOf(base);
    if (seen.has(fingerprint)) {
      err('targa', 'DUPLICATE_IN_FILE');
      return;
    }
    seen.add(fingerprint);
    records.push({
      line,
      ...base,
      day,
      product,
      vatCents,
      country,
      cardLast4,
      tollClass,
      fingerprint,
    });
  });
  return { columns, records, errors };
}
