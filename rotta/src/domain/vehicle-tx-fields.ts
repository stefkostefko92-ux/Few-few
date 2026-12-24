import { normHeader } from './registry-import.js';

/** Колоните на вноса от картите за гориво и пътните такси (SPEC инв. 103): полета по вид и имената им във файловете. */

export const TX_KINDS = ['FUEL', 'TOLL'] as const;
export type TxKind = (typeof TX_KINDS)[number];
export const FUEL_PRODUCTS = ['DIESEL', 'HVO', 'ADBLUE', 'PETROL', 'OTHER'] as const;
export type FuelProduct = (typeof FUEL_PRODUCTS)[number];

interface FieldDef {
  key: string;
  kinds: readonly TxKind[];
  aliases: readonly string[];
}
const BOTH = TX_KINDS;
const FIELD_DEFS: readonly FieldDef[] = [
  {
    key: 'data',
    kinds: BOTH,
    aliases: [
      'date',
      'datetime',
      'dataeora',
      'dataora',
      'datatransazione',
      'datarifornimento',
      'datauscita',
      'datatransito',
    ],
  },
  {
    key: 'ora',
    kinds: BOTH,
    aliases: ['time', 'orario', 'oratransazione', 'orauscita', 'oratransito'],
  },
  {
    key: 'targa',
    kinds: BOTH,
    aliases: ['plate', 'licenseplate', 'targaveicolo', 'veicolo', 'vehicle'],
  },
  {
    key: 'prodotto',
    kinds: ['FUEL'],
    aliases: ['product', 'carburante', 'descrizioneprodotto', 'fuel'],
  },
  {
    key: 'litri',
    kinds: ['FUEL'],
    aliases: ['liters', 'litres', 'quantita', 'quantity', 'qta', 'volume'],
  },
  {
    key: 'netto',
    kinds: BOTH,
    aliases: ['net', 'imponibile', 'importonetto', 'netamount', 'amountnet'],
  },
  { key: 'iva', kinds: BOTH, aliases: ['vat', 'importoiva', 'vatamount'] },
  {
    key: 'lordo',
    kinds: BOTH,
    aliases: [
      'gross',
      'totale',
      'importo',
      'importolordo',
      'totaleivato',
      'total',
      'amount',
      'grossamount',
    ],
  },
  { key: 'paese', kinds: ['FUEL'], aliases: ['country', 'nazione', 'stato'] },
  {
    key: 'impianto',
    kinds: ['FUEL'],
    aliases: ['stazione', 'station', 'puntovendita', 'distributore', 'localita', 'location'],
  },
  { key: 'carta', kinds: ['FUEL'], aliases: ['numerocarta', 'card', 'cardnumber', 'pan'] },
  {
    key: 'documento',
    kinds: BOTH,
    aliases: [
      'numerodocumento',
      'transactionid',
      'idtransazione',
      'scontrino',
      'document',
      'riferimento',
    ],
  },
  {
    key: 'entrata',
    kinds: ['TOLL'],
    aliases: ['entry', 'caselloentrata', 'stazioneentrata', 'ingresso'],
  },
  { key: 'uscita', kinds: ['TOLL'], aliases: ['exit', 'casellouscita', 'stazioneuscita'] },
  { key: 'classe', kinds: ['TOLL'], aliases: ['class', 'classeveicolo', 'vehicleclass'] },
];

const defsOf = (kind: TxKind) => FIELD_DEFS.filter((f) => f.kinds.includes(kind));
export const txFields = (kind: TxKind): string[] => defsOf(kind).map((f) => f.key);

/** „AB-123.cd“ → „AB123CD“: номерът без интервали, тирета и точки, с главни букви. */
export const normPlate = (s: string): string => s.replace(/[\s.\-]/g, '').toUpperCase();

/** Продуктът по текста на издателя; HVO преди дизела („Gasolio HVO“), иначе OTHER. */
export function productOf(text: string): FuelProduct {
  const s = normHeader(text);
  if (s.includes('hvo')) return 'HVO';
  if (s.includes('adblue') || s.includes('urea')) return 'ADBLUE';
  if (/benzina|petrol|gasoline|senzapiombo|unleaded/.test(s)) return 'PETROL';
  if (/gasolio|diesel|gasoil/.test(s)) return 'DIESEL';
  return 'OTHER';
}

export function detectTxColumns(kind: TxKind, header: readonly string[]): (string | null)[] {
  const byAlias = new Map<string, string>();
  for (const f of defsOf(kind)) {
    byAlias.set(f.key, f.key);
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

/** `?columns=data,,targa,netto` → полетата по позиция; непознат или повторен ключ, друга дължина → null. */
export function txColumnsFromParam(
  kind: TxKind,
  param: string,
  width: number,
): (string | null)[] | null {
  const parts = param.split(',').map((p) => p.trim());
  if (parts.length !== width) return null;
  const known = new Set(txFields(kind));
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
