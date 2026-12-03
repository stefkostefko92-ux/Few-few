import type { z } from 'zod';
import { MAX_COLUMNS, type ImportError } from './csv-import.js';
import { CustomerBody, DriverBody, VehicleBody } from './registry-schemas.js';

/**
 * Пренасянето на регистрите от друг софтуер (SPEC инв. 82). Чиста логика: познава колоните по заглавието (на
 * италиански или английски, с имената от разпространени износи), подготвя стойностите, пуска ги през схемата на
 * ръчното създаване и намира дубликатите — в самия файл и спрямо вече записаните.
 */

export const REGISTRY_KINDS = ['drivers', 'vehicles', 'trailers', 'customers'] as const;
export type RegistryKind = (typeof REGISTRY_KINDS)[number];
export const REGISTRY_MAX_ROWS = 2000;

export interface DataOf {
  drivers: z.infer<typeof DriverBody>;
  vehicles: z.infer<typeof VehicleBody>;
  trailers: z.infer<typeof VehicleBody>;
  customers: z.infer<typeof CustomerBody>;
}
const SCHEMAS: { [K in RegistryKind]: z.ZodType<DataOf[K]> } = {
  drivers: DriverBody,
  vehicles: VehicleBody,
  trailers: VehicleBody,
  customers: CustomerBody,
};

interface FieldDef {
  key: string;
  /** Заглавието в шаблона. */
  header: string;
  /** Нормализирани заглавия (виж normHeader), които значат това поле. */
  aliases: readonly string[];
  required?: true;
  prep?: (v: string) => string;
}

const noSpaces = (v: string) => v.replace(/\s+/g, '');
const ITALY = new Set(['it', 'ita', 'italia', 'italy']);

const description: FieldDef = {
  key: 'description',
  header: 'descrizione',
  aliases: [
    'descrizione',
    'description',
    'desc',
    'marca',
    'modello',
    'model',
    'marcamodello',
    'tipo',
    'type',
  ],
};
const PLATE = ['targa', 'plate', 'numberplate', 'licenseplate', 'registration'];

const FIELDS: { [K in RegistryKind]: readonly FieldDef[] } = {
  drivers: [
    {
      key: 'firstName',
      header: 'nome',
      aliases: ['nome', 'firstname', 'first', 'givenname'],
      required: true,
    },
    {
      key: 'lastName',
      header: 'cognome',
      aliases: ['cognome', 'lastname', 'surname', 'familyname'],
      required: true,
    },
    {
      key: 'phone',
      header: 'telefono',
      aliases: ['telefono', 'tel', 'cellulare', 'cell', 'mobile', 'phone', 'telephone', 'recapito'],
    },
    {
      key: 'locale',
      header: 'lingua',
      aliases: ['lingua', 'language', 'locale', 'lang'],
      prep: (v) => v.toLowerCase(),
    },
  ],
  vehicles: [
    {
      key: 'plate',
      header: 'targa',
      aliases: [
        ...PLATE,
        'targamezzo',
        'targamotrice',
        'targatrattore',
        'targaveicolo',
        'vehicleplate',
      ],
      required: true,
    },
    description,
  ],
  trailers: [
    {
      key: 'plate',
      header: 'targa',
      aliases: [...PLATE, 'targarimorchio', 'targasemirimorchio', 'trailerplate'],
      required: true,
    },
    description,
  ],
  customers: [
    {
      key: 'name',
      header: 'ragione_sociale',
      aliases: [
        'ragionesociale',
        'denominazione',
        'nome',
        'name',
        'cliente',
        'customer',
        'azienda',
        'company',
        'companyname',
        'intestazione',
      ],
      required: true,
    },
    {
      key: 'vatNumber',
      header: 'partita_iva',
      aliases: ['partitaiva', 'piva', 'pi', 'iva', 'vat', 'vatnumber', 'vatno', 'vatid'],
      prep: (v) => v.replace(/[\s.]/g, '').toUpperCase(),
    },
    {
      key: 'taxCode',
      header: 'codice_fiscale',
      aliases: ['codicefiscale', 'cf', 'codfiscale', 'codfisc', 'taxcode', 'fiscalcode'],
      prep: noSpaces,
    },
    {
      key: 'sdiCode',
      header: 'codice_sdi',
      aliases: [
        'codicesdi',
        'sdi',
        'codicedestinatario',
        'coddestinatario',
        'coddest',
        'codiceunivoco',
        'recipientcode',
      ],
      prep: noSpaces,
    },
    { key: 'pec', header: 'pec', aliases: ['pec', 'emailpec', 'indirizzopec', 'pecaddress'] },
    {
      key: 'email',
      header: 'email',
      aliases: ['email', 'mail', 'emailaddress', 'postaelettronica'],
    },
    {
      key: 'phone',
      header: 'telefono',
      aliases: ['telefono', 'tel', 'phone', 'telephone', 'cellulare'],
    },
    { key: 'address', header: 'indirizzo', aliases: ['indirizzo', 'via', 'address', 'street'] },
    {
      key: 'postalCode',
      header: 'cap',
      aliases: ['cap', 'postalcode', 'zip', 'zipcode', 'codicepostale', 'postcode'],
    },
    { key: 'city', header: 'citta', aliases: ['citta', 'comune', 'localita', 'city', 'town'] },
    { key: 'province', header: 'provincia', aliases: ['provincia', 'prov', 'pr', 'province'] },
    {
      key: 'country',
      header: 'nazione',
      aliases: ['nazione', 'paese', 'stato', 'country', 'nation'],
      prep: (v) => (ITALY.has(v.toLowerCase()) ? 'IT' : v),
    },
  ],
};

/** Ключовете на полетата по вид — редът е редът в шаблона. */
export const REGISTRY_FIELDS: { [K in RegistryKind]: readonly string[] } = {
  drivers: FIELDS.drivers.map((f) => f.key),
  vehicles: FIELDS.vehicles.map((f) => f.key),
  trailers: FIELDS.trailers.map((f) => f.key),
  customers: FIELDS.customers.map((f) => f.key),
};

/** Полето, на което се показва дубликатът. */
const KEY_FIELD: { [K in RegistryKind]: string } = {
  drivers: 'lastName',
  vehicles: 'plate',
  trailers: 'plate',
  customers: 'name',
};

export const registryTemplate = (kind: RegistryKind): string =>
  `${FIELDS[kind].map((f) => f.header).join(';')}\n`;

/** „Ragione Sociale“, „P.IVA“, „Città“, „ragione_sociale“ → ragionesociale, piva, citta. */
export const normHeader = (h: string): string =>
  h
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Полето на всяка колона; втора колона за същото поле се пропуска. */
export function detectColumns(kind: RegistryKind, header: readonly string[]): (string | null)[] {
  const byAlias = new Map<string, string>();
  for (const f of FIELDS[kind]) {
    byAlias.set(normHeader(f.key), f.key);
    for (const a of f.aliases) byAlias.set(a, f.key);
  }
  const taken = new Set<string>();
  return header.map((h) => {
    const field = byAlias.get(normHeader(h));
    if (!field || taken.has(field)) return null;
    taken.add(field);
    return field;
  });
}

/** `?columns=plate,,description` → полетата по позиция; непознат или повторен ключ, друга дължина → null. */
export function columnsFromParam(
  kind: RegistryKind,
  param: string,
  width: number,
): (string | null)[] | null {
  const parts = param.split(',').map((p) => p.trim());
  if (parts.length !== width) return null;
  const known = new Set(REGISTRY_FIELDS[kind]);
  const seen = new Set<string>();
  const out: (string | null)[] = [];
  for (const p of parts) {
    if (!p) {
      out.push(null);
      continue;
    }
    if (!known.has(p) || seen.has(p)) return null;
    seen.add(p);
    out.push(p);
  }
  return out;
}

/** Какво прави два записа един и същ (SPEC инв. 82). */
export interface Identity {
  name: string;
  vat: string | null;
  cf: string | null;
}

const fold = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const plateKey = (p: string) => p.toUpperCase().replace(/[\s-]/g, '');
const vatKey = (v: string) => {
  const x = v.replace(/[\s.]/g, '').toUpperCase();
  return x.startsWith('IT') ? x.slice(2) : x;
};

export function identityOf(kind: RegistryKind, row: Readonly<Record<string, unknown>>): Identity {
  const s = (k: string): string | null => {
    const v = row[k];
    return typeof v === 'string' && v.trim() ? v : null;
  };
  switch (kind) {
    case 'drivers':
      return {
        name: `${fold(s('firstName') ?? '')}|${fold(s('lastName') ?? '')}`,
        vat: null,
        cf: null,
      };
    case 'vehicles':
    case 'trailers':
      return { name: plateKey(s('plate') ?? ''), vat: null, cf: null };
    case 'customers': {
      const vat = s('vatNumber');
      const cf = s('taxCode');
      return {
        name: fold(s('name') ?? ''),
        vat: vat ? vatKey(vat) : null,
        cf: cf ? noSpaces(cf).toUpperCase() : null,
      };
    }
  }
}

export interface Matcher {
  has(r: { identity: Identity }): boolean;
  add(r: { identity: Identity }): void;
}

/**
 * Същият ДДС номер или същият codice fiscale — същият запис; иначе същото име, ако идентификаторите не се
 * разминават. За шофьорите и номерата има само име.
 */
export function createMatcher(
  kind: RegistryKind,
  existing: readonly Readonly<Record<string, unknown>>[],
): Matcher {
  const vats = new Set<string>();
  const cfs = new Set<string>();
  const names = new Map<string, Identity[]>();
  const add = (id: Identity) => {
    if (id.vat) vats.add(id.vat);
    if (id.cf) cfs.add(id.cf);
    names.set(id.name, [...(names.get(id.name) ?? []), id]);
  };
  for (const row of existing) add(identityOf(kind, row));
  return {
    has: ({ identity: id }) =>
      (id.vat !== null && vats.has(id.vat)) ||
      (id.cf !== null && cfs.has(id.cf)) ||
      (names.get(id.name) ?? []).some(
        (o) => !(id.vat && o.vat && id.vat !== o.vat) && !(id.cf && o.cf && id.cf !== o.cf),
      ),
    add: ({ identity }) => add(identity),
  };
}

export interface RegistryRecord<K extends RegistryKind> {
  line: number;
  data: DataOf[K];
  identity: Identity;
}

export interface RegistryMapping<K extends RegistryKind> {
  columns: { header: string; field: string | null }[];
  records: RegistryRecord<K>[];
  errors: ImportError[];
}

/** Редовете на файла → записи, готови за базата, и грешките по ред (заглавието е ред 1). */
export function mapRegistryRows<K extends RegistryKind>(
  kind: K,
  rows: readonly (readonly string[])[],
  override?: readonly (string | null)[],
): RegistryMapping<K> {
  const [header, ...data] = rows;
  if (!header || data.length === 0) {
    return { columns: [], records: [], errors: [{ line: 0, field: '', code: 'EMPTY' }] };
  }
  if (header.length > MAX_COLUMNS) {
    return { columns: [], records: [], errors: [{ line: 1, field: '', code: 'TOO_MANY_COLUMNS' }] };
  }
  if (data.length > REGISTRY_MAX_ROWS) {
    return { columns: [], records: [], errors: [{ line: 0, field: '', code: 'TOO_MANY_ROWS' }] };
  }
  const fields = override ? [...override] : detectColumns(kind, header);
  const columns = header.map((h, i) => ({ header: h.trim(), field: fields[i] ?? null }));
  const defs = FIELDS[kind];
  const missing = defs.filter((f) => f.required && !fields.includes(f.key));
  if (missing.length) {
    return {
      columns,
      records: [],
      errors: missing.map((f) => ({ line: 0, field: f.key, code: 'MISSING_COLUMN' })),
    };
  }

  const errors: ImportError[] = [];
  const records: RegistryRecord<K>[] = [];
  const inFile = createMatcher(kind, []);
  data.forEach((row, i) => {
    const line = i + 2;
    const raw: Record<string, string> = {};
    fields.forEach((key, col) => {
      if (!key) return;
      const v = (row[col] ?? '').trim();
      if (!v) return;
      const def = defs.find((f) => f.key === key);
      raw[key] = def?.prep ? def.prep(v) : v;
    });
    const required = defs.filter((f) => f.required && raw[f.key] === undefined).map((f) => f.key);
    for (const field of required) errors.push({ line, field, code: 'REQUIRED' });
    const parsed = SCHEMAS[kind].safeParse(raw);
    if (!parsed.success) {
      const invalid = new Set(
        parsed.error.issues
          .map((is) => String(is.path[0] ?? ''))
          .filter((f) => !required.includes(f)),
      );
      for (const field of invalid) errors.push({ line, field, code: 'INVALID' });
      return;
    }
    if (required.length) return;
    const record = { line, data: parsed.data, identity: identityOf(kind, parsed.data) };
    if (inFile.has(record)) {
      errors.push({ line, field: KEY_FIELD[kind], code: 'DUPLICATE_IN_FILE' });
      return;
    }
    inFile.add(record);
    records.push(record);
  });
  return { columns, records, errors };
}

/** Стойностите за прегледа — само полетата на вида, като текст. */
export function previewValues(
  kind: RegistryKind,
  data: Readonly<Record<string, unknown>>,
): Record<string, string | null> {
  return Object.fromEntries(
    REGISTRY_FIELDS[kind].map((k) => {
      const v = data[k];
      return [k, typeof v === 'string' ? v : null];
    }),
  );
}
