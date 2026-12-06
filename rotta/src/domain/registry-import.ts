import type { z } from 'zod';
import { MAX_COLUMNS, type ImportError } from './csv-import.js';
import { FIELD_DEFS, KEY_FIELD, REGISTRY_FIELDS, type RegistryKind } from './registry-fields.js';
import { createMatcher, identityOf, type Identity } from './registry-match.js';
import { CustomerBody, DriverBody, TruckImportBody, VehicleBody } from './registry-schemas.js';

export {
  REGISTRY_FIELDS,
  REGISTRY_KINDS,
  registryTemplate,
  type RegistryKind,
} from './registry-fields.js';
export { createMatcher, identityOf, type Identity, type Matcher } from './registry-match.js';

/**
 * Пренасянето на регистрите от друг софтуер (SPEC инв. 82). Чиста логика: познава колоните по заглавието (на
 * италиански или английски, с имената от разпространени износи), подготвя стойностите, пуска ги през схемата на
 * ръчното създаване и намира дубликатите — в самия файл и спрямо вече записаните.
 */

export const REGISTRY_MAX_ROWS = 2000;

export interface DataOf {
  drivers: z.infer<typeof DriverBody>;
  vehicles: z.output<typeof TruckImportBody>;
  trailers: z.infer<typeof VehicleBody>;
  customers: z.infer<typeof CustomerBody>;
}
const SCHEMAS: { [K in RegistryKind]: z.ZodType<DataOf[K]> } = {
  drivers: DriverBody,
  vehicles: TruckImportBody,
  trailers: VehicleBody,
  customers: CustomerBody,
};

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
  for (const f of FIELD_DEFS[kind]) {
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

/**
 * Редовете на файла → записи, готови за базата, и грешките по ред (заглавието е ред 1). `lines` — физическият ред
 * на всеки от `rows` (parseCsvLines); без него ред N е N-ият запис.
 */
export function mapRegistryRows<K extends RegistryKind>(
  kind: K,
  rows: readonly (readonly string[])[],
  override?: readonly (string | null)[],
  lines?: readonly number[],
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
  const defs = FIELD_DEFS[kind];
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
    const line = lines?.[i + 1] ?? i + 2;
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
