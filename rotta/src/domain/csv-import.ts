import { loadingDmOf, parseNeeds, type StopNeed } from './stop-needs.js';

/**
 * Вносът на поръчки от CSV (SPEC инв. 74). Чиста логика: парсер по RFC 4180 (кавички, „;“ или „,“), заглавия
 * на италиански или английски, ред = доставка (с натоварване по желание); редовете с еднаква дата и референция
 * са един курс. Сумите — цели центове, теглото — цели грамове, без float.
 */

export const MAX_ROWS = 500;
/** Шаблонът има 22 колони; над 64 е грешка, не работа за сървъра (ревюто от 02.12.2026). */
export const MAX_COLUMNS = 64;

const FIELDS = {
  data: ['date'],
  riferimento: ['rif', 'reference', 'ref'],
  cliente: ['committente', 'customer'],
  ritiro_nome: ['pickup_name'],
  ritiro_indirizzo: ['pickup_address'],
  ritiro_citta: ['pickup_city'],
  ritiro_cap: ['pickup_postal_code', 'pickup_zip'],
  ritiro_provincia: ['ritiro_prov', 'pickup_province'],
  consegna_nome: ['delivery_name'],
  consegna_indirizzo: ['delivery_address'],
  consegna_citta: ['delivery_city'],
  consegna_cap: ['delivery_postal_code', 'delivery_zip'],
  consegna_provincia: ['consegna_prov', 'delivery_province'],
  consegna_paese: ['delivery_country'],
  merce: ['goods'],
  colli: ['packages'],
  peso_kg: ['weight_kg'],
  contrassegno: ['cod'],
  prezzo: ['price'],
  note: ['notes'],
  /** SPEC инв. 86 — накрая, за да не местят колоните на заварените файлове. */
  metri_pianale: ['loading_meters'],
  caratteristiche: ['needs'],
} as const;
type Field = keyof typeof FIELDS;
const ALIAS = new Map<string, Field>();
for (const [k, aliases] of Object.entries(FIELDS) as [Field, readonly string[]][]) {
  ALIAS.set(k, k);
  for (const a of aliases) ALIAS.set(a, k);
}

/** Шаблонът за изтегляне — заглавията са същите, които парсерът чете. */
export const IMPORT_TEMPLATE = `${Object.keys(FIELDS).join(';')}\n`;

export function parseCsv(input: string): string[][] {
  return parseCsvLines(input).rows;
}

/**
 * Редовете на файла и физическият ред, на който почва всеки (от 1): празните редове се пропускат, а клетка в
 * кавички може да заеме няколко реда — грешката трябва да сочи реда, който човек вижда в Excel.
 */
export function parseCsvLines(input: string): { rows: string[][]; lines: number[] } {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delim =
    (firstLine.match(/;/g) ?? []).length >= (firstLine.match(/,/g) ?? []).length ? ';' : ',';
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const end = () => {
    row.push(cell);
    if (row.some((c) => c.trim() !== '')) {
      rows.push(row);
      lines.push(start);
    }
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const newline = ch === '\n' || (ch === '\r' && text[i + 1] !== '\n');
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else {
        cell += ch;
        if (newline) line++;
      }
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      end();
      line++;
      start = line;
    } else cell += ch;
  }
  end();
  return { rows, lines };
}

export interface ImportStop {
  kind: 'PICKUP' | 'DELIVERY';
  name: string;
  address: string;
  city?: string;
  postalCode?: string;
  province?: string;
  country?: string;
  goodsDescription?: string;
  packageCount?: number;
  grossWeightGrams?: number;
  expectedCents?: number;
  notes?: string;
  needs?: StopNeed[];
  loadingDm?: number;
}
export interface ImportTrip {
  line: number;
  date: string;
  reference: string | null;
  customerName: string | null;
  priceCents: number | null;
  stops: ImportStop[];
}
export interface ImportError {
  line: number;
  field: string;
  code: string;
}

const norm = (h: string): string =>
  h
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/** „2026-12-05“ или „05/12/2026“ → „2026-12-05“; несъществуваща дата → null. */
export function csvDate(v: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) ?? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = v.includes('/') ? [m[3]!, m[2]!, m[1]!] : [m[1]!, m[2]!, m[3]!];
  const iso = `${y}-${mo}-${d}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}

/** „1.250,50“, „1250.5“, „10“ → цели единици × 10^decimals; невалидно → null. */
export function csvDecimal(v: string, decimals: number): number | null {
  let s = v.replace(/[\s€]/g, '');
  if (s.includes('.') && s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const m = new RegExp(`^(\\d{1,9})(?:\\.(\\d{1,${decimals}}))?$`).exec(s);
  if (!m) return null;
  return Number(m[1]) * 10 ** decimals + Number((m[2] ?? '').padEnd(decimals, '0'));
}

/** `lines` — физическият ред на всеки от `rows` (parseCsvLines); без него ред N е N-ият запис. */
export function mapRows(
  rows: string[][],
  lines?: readonly number[],
): { trips: ImportTrip[]; errors: ImportError[] } {
  const [header, ...data] = rows;
  if (!header) return { trips: [], errors: [{ line: 0, field: '', code: 'EMPTY' }] };
  if (header.length > MAX_COLUMNS) {
    return { trips: [], errors: [{ line: 1, field: '', code: 'TOO_MANY_COLUMNS' }] };
  }
  const errors: ImportError[] = [];
  const cols: (Field | null)[] = header.map((h) => ALIAS.get(norm(h)) ?? null);
  // Индексът на всяка колона — веднъж (първото срещане), не indexOf на всяко поле на всеки ред.
  const index = new Map<Field, number>();
  cols.forEach((c, i) => {
    if (c && !index.has(c)) index.set(c, i);
  });
  header.forEach((h, i) => {
    if (!cols[i] && h.trim()) errors.push({ line: 1, field: h.trim(), code: 'UNKNOWN_COLUMN' });
  });
  if (errors.length) return { trips: [], errors };
  if (data.length > MAX_ROWS)
    return { trips: [], errors: [{ line: 0, field: '', code: 'TOO_MANY_ROWS' }] };

  const trips: ImportTrip[] = [];
  const groups = new Map<string, ImportTrip>();
  data.forEach((cells, idx) => {
    const line = lines?.[idx + 1] ?? idx + 2;
    const get = (f: Field): string => {
      const i = index.get(f);
      return i === undefined ? '' : (cells[i] ?? '').trim();
    };
    const err = (field: Field, code: string) => errors.push({ line, field, code });
    const opt = (f: Field) => get(f) || undefined;
    const before = errors.length;

    const date = csvDate(get('data'));
    if (!date) err('data', 'DATE');
    if (!get('consegna_nome')) err('consegna_nome', 'REQUIRED');
    if (!get('consegna_indirizzo')) err('consegna_indirizzo', 'REQUIRED');
    const num = (f: Field, decimals: number, code: string) => {
      if (!get(f)) return undefined;
      const v = csvDecimal(get(f), decimals);
      if (v === null) err(f, code);
      return v ?? undefined;
    };
    const packages = get('colli');
    if (packages && !/^\d{1,6}$/.test(packages)) err('colli', 'NUMBER');
    const grams = num('peso_kg', 3, 'NUMBER');
    const cod = num('contrassegno', 2, 'AMOUNT');
    const price = num('prezzo', 2, 'AMOUNT');
    const loadingDm = get('metri_pianale') ? loadingDmOf(get('metri_pianale')) : undefined;
    if (loadingDm === null) err('metri_pianale', 'LOADING');
    const needs = get('caratteristiche') ? parseNeeds(get('caratteristiche')) : undefined;
    if (needs === null) err('caratteristiche', 'NEEDS');
    const hasPickup = [
      'ritiro_nome',
      'ritiro_indirizzo',
      'ritiro_citta',
      'ritiro_cap',
      'ritiro_provincia',
    ].some((f) => get(f as Field));
    if (hasPickup && !get('ritiro_nome')) err('ritiro_nome', 'REQUIRED');
    if (hasPickup && !get('ritiro_indirizzo')) err('ritiro_indirizzo', 'REQUIRED');
    if (errors.length > before || !date) return;

    const stops: ImportStop[] = [];
    if (hasPickup) {
      stops.push({
        kind: 'PICKUP',
        name: get('ritiro_nome'),
        address: get('ritiro_indirizzo'),
        city: opt('ritiro_citta'),
        postalCode: opt('ritiro_cap'),
        province: opt('ritiro_provincia')?.toUpperCase(),
      });
    }
    stops.push({
      kind: 'DELIVERY',
      name: get('consegna_nome'),
      address: get('consegna_indirizzo'),
      city: opt('consegna_citta'),
      postalCode: opt('consegna_cap'),
      province: opt('consegna_provincia')?.toUpperCase(),
      country: opt('consegna_paese')?.toUpperCase(),
      goodsDescription: opt('merce'),
      packageCount: packages ? Number(packages) : undefined,
      grossWeightGrams: grams,
      expectedCents: cod,
      notes: opt('note'),
      needs: needs ?? undefined,
      loadingDm: loadingDm ?? undefined,
    });
    const reference = get('riferimento') || null;
    const key = reference ? `${date}|${reference}` : null;
    const existing = key ? groups.get(key) : undefined;
    if (existing) {
      // Един курс — един възложител: друг клиент в същата група е грешка, не тихо сливане.
      const cliente = get('cliente');
      if (
        cliente &&
        existing.customerName &&
        cliente.toLowerCase() !== existing.customerName.toLowerCase()
      ) {
        errors.push({ line, field: 'cliente', code: 'CUSTOMER_MISMATCH' });
        return;
      }
      existing.stops.push(...stops);
      if (price !== undefined) existing.priceCents = (existing.priceCents ?? 0) + price;
      existing.customerName ??= get('cliente') || null;
      return;
    }
    const trip: ImportTrip = {
      line,
      date,
      reference,
      customerName: get('cliente') || null,
      priceCents: price ?? null,
      stops,
    };
    trips.push(trip);
    if (key) groups.set(key, trip);
  });
  return { trips: errors.length ? [] : trips, errors };
}
