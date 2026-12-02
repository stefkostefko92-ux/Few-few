/**
 * Електронната фактура FatturaPA (SPEC инв. 71): FPR12 (между частни лица), TD01, по XSD v1.2.2 на
 * fatturapa.gov.it. Чиста функция — без база и часовник. Сумите са цели евроцентове; ДДС се смята по ставка в
 * обобщението и се закръгля половината нагоре. Rotta не изпраща към SdI — файлът се качва от превозвача.
 */

export interface PartyBase {
  name: string;
  vatNumber: string | null;
  taxCode: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  country: string;
}
export interface Cedente extends PartyBase {
  regimeFiscale: string;
  rea: { office: string; number: string } | null;
  iban: string | null;
}
export interface Cessionario extends PartyBase {
  /** Codice destinatario (7 знака); без него — 0000000 и по желание PEC. */
  sdiCode: string | null;
  pec: string | null;
}

export interface InvoiceLineDoc {
  description: string;
  quantity: number;
  unitPriceCents: number;
  /** Ставката в базисни точки: 2200 = 22 %. */
  vatRate: number;
  natura: string | null;
  legalRef: string | null;
}

export interface InvoiceDoc {
  number: string;
  date: string;
  dueDate: string | null;
  progressivo: string;
  bollo: boolean;
  /** Scissione dei pagamenti (чл. 17-ter): EsigibilitaIVA „S“, възложителят плаща само основата. */
  splitPayment?: boolean;
  causale: string | null;
  paymentMethod: string | null;
  lines: InvoiceLineDoc[];
}

export interface VatGroup {
  vatRate: number;
  natura: string | null;
  legalRef: string | null;
  taxableCents: number;
  vatCents: number;
}

export const BOLLO_CENTS = 200;

/** Цели центове → „1234.56“ (без float). */
export function amount(cents: number): string {
  if (!Number.isSafeInteger(cents)) throw new Error('сумата не е цяло число центове');
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
const rate = (bp: number): string => amount(bp);

export const lineTotal = (l: Pick<InvoiceLineDoc, 'quantity' | 'unitPriceCents'>): number =>
  l.quantity * l.unitPriceCents;

/** ДДС върху основа в центове по ставка в базисни точки — половината нагоре. */
export function vatOf(taxableCents: number, vatRate: number): number {
  const sign = taxableCents < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(taxableCents) * vatRate + 5000) / 10000);
}

export function summarize(lines: InvoiceLineDoc[]): {
  groups: VatGroup[];
  taxableCents: number;
  vatCents: number;
  totalCents: number;
  noVatCents: number;
} {
  const groups = new Map<string, VatGroup>();
  for (const l of lines) {
    const key = `${l.vatRate}|${l.natura ?? ''}|${l.legalRef ?? ''}`;
    const g = groups.get(key) ?? {
      vatRate: l.vatRate,
      natura: l.natura,
      legalRef: l.legalRef,
      taxableCents: 0,
      vatCents: 0,
    };
    g.taxableCents += lineTotal(l);
    groups.set(key, g);
  }
  const list = [...groups.values()].map((g) => ({
    ...g,
    vatCents: vatOf(g.taxableCents, g.vatRate),
  }));
  const taxableCents = list.reduce((n, g) => n + g.taxableCents, 0);
  const vatCents = list.reduce((n, g) => n + g.vatCents, 0);
  const noVatCents = list.filter((g) => g.vatRate === 0).reduce((n, g) => n + g.taxableCents, 0);
  return { groups: list, taxableCents, vatCents, totalCents: taxableCents + vatCents, noVatCents };
}

// Кирилица → латиница по българската система (Закон за транслитерацията); SdI приема само латиница-1.
const CYR: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ъ: 'a',
  ь: 'y',
  ю: 'yu',
  я: 'ya',
  ё: 'yo',
  ы: 'y',
  э: 'e',
};
const PUNCT: Record<string, string> = {
  '–': '-',
  '—': '-',
  '−': '-',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '→': '->',
  '←': '<-',
  '…': '...',
  '€': 'EUR',
  '•': '-',
  ' ': ' ',
  ' ': ' ',
};

/** Текст за полетата „Latin“ на XSD: латиница-1, без контролни знаци, до `max` знака. */
export function latin(input: string, max: number): string {
  let out = '';
  for (const ch of input.replace(/[\u0000-\u001F\u007F]+/g, ' ')) {
    const code = ch.codePointAt(0) ?? 0;
    if (PUNCT[ch] !== undefined) out += PUNCT[ch];
    else if (code <= 0xff) out += ch;
    else {
      const low = ch.toLowerCase();
      const t = CYR[low];
      if (t !== undefined) out += ch === low ? t : t.charAt(0).toUpperCase() + t.slice(1);
      else out += ch.normalize('NFKD').replace(/[^\u0000-ÿ]/g, '');
    }
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const el = (name: string, value: string): string => `<${name}>${esc(value)}</${name}>`;
const opt = (name: string, value: string | null | undefined): string =>
  value ? el(name, value) : '';

/** „IT01234567890“ или „01234567890“ → { IT, 01234567890 }; гръцкият префикс е EL. */
export function splitVat(vat: string, country: string): { country: string; code: string } {
  const v = vat.replace(/[\s.-]/g, '').toUpperCase();
  const m = /^([A-Z]{2})(.+)$/.exec(v);
  if (m && !/^\d/.test(v)) return { country: m[1]!, code: m[2]! };
  return { country: country === 'GR' ? 'EL' : country, code: v };
}

/** ProgressivoInvio: 5 знака в база 36 — уникален за изпращача. */
export function progressivo(n: number): string {
  if (!Number.isSafeInteger(n) || n < 1 || n >= 36 ** 5)
    throw new Error('изчерпан ProgressivoInvio');
  return n.toString(36).toUpperCase().padStart(5, '0');
}

const transmitterCode = (c: Cedente): string =>
  c.taxCode ?? splitVat(c.vatNumber ?? '', c.country).code;

export function fileName(c: Cedente, prog: string): string {
  return `IT${transmitterCode(c)}_${prog}.xml`;
}

export type InvoiceProblem =
  | 'cedente.vatNumber'
  | 'cedente.address'
  | 'cedente.postalCode'
  | 'cedente.city'
  | 'cessionario.vatOrTaxCode'
  | 'cessionario.address'
  | 'cessionario.postalCode'
  | 'cessionario.city';

const italianCap = (p: PartyBase): boolean =>
  p.country !== 'IT' || /^\d{5}$/.test(p.postalCode ?? '');

/** Какво липсва, за да мине файлът през SdI; празен списък = може да се издаде. */
export function invoiceProblems(c: Cedente, b: Cessionario): InvoiceProblem[] {
  const out: InvoiceProblem[] = [];
  if (!c.vatNumber) out.push('cedente.vatNumber');
  if (!c.address) out.push('cedente.address');
  if (!italianCap(c) || !c.postalCode) out.push('cedente.postalCode');
  if (!c.city) out.push('cedente.city');
  if (!b.vatNumber && !b.taxCode) out.push('cessionario.vatOrTaxCode');
  if (!b.address) out.push('cessionario.address');
  if (!italianCap(b)) out.push('cessionario.postalCode');
  if (!b.city) out.push('cessionario.city');
  return out;
}

function sede(p: PartyBase): string {
  const it = p.country === 'IT';
  return (
    '<Sede>' +
    el('Indirizzo', latin(p.address ?? '', 60)) +
    el('CAP', it ? (p.postalCode ?? '') : '00000') +
    el('Comune', latin(p.city ?? '', 60)) +
    (it && p.province && /^[A-Z]{2}$/.test(p.province) ? el('Provincia', p.province) : '') +
    el('Nazione', p.country) +
    '</Sede>'
  );
}

const idIva = (p: PartyBase): string => {
  if (!p.vatNumber) return '';
  const v = splitVat(p.vatNumber, p.country);
  return `<IdFiscaleIVA>${el('IdPaese', v.country)}${el('IdCodice', v.code.slice(0, 28))}</IdFiscaleIVA>`;
};

export function buildFatturaPA(d: InvoiceDoc, c: Cedente, b: Cessionario): string {
  const problems = invoiceProblems(c, b);
  if (problems.length) throw new Error(`непълни данни: ${problems.join(', ')}`);
  if (!d.lines.length) throw new Error('фактура без редове');
  const s = summarize(d.lines);
  const foreign = b.country !== 'IT';
  const recipient = foreign ? 'XXXXXXX' : (b.sdiCode ?? '0000000');

  const header =
    '<FatturaElettronicaHeader>' +
    '<DatiTrasmissione>' +
    `<IdTrasmittente>${el('IdPaese', 'IT')}${el('IdCodice', transmitterCode(c))}</IdTrasmittente>` +
    el('ProgressivoInvio', d.progressivo) +
    el('FormatoTrasmissione', 'FPR12') +
    el('CodiceDestinatario', recipient) +
    (!foreign && !b.sdiCode ? opt('PECDestinatario', b.pec) : '') +
    '</DatiTrasmissione>' +
    '<CedentePrestatore>' +
    '<DatiAnagrafici>' +
    idIva(c) +
    opt('CodiceFiscale', c.taxCode) +
    `<Anagrafica>${el('Denominazione', latin(c.name, 80))}</Anagrafica>` +
    el('RegimeFiscale', c.regimeFiscale) +
    '</DatiAnagrafici>' +
    sede(c) +
    (c.rea
      ? `<IscrizioneREA>${el('Ufficio', c.rea.office)}${el('NumeroREA', latin(c.rea.number, 20))}` +
        `${el('StatoLiquidazione', 'LN')}</IscrizioneREA>`
      : '') +
    '</CedentePrestatore>' +
    '<CessionarioCommittente>' +
    '<DatiAnagrafici>' +
    idIva(b) +
    (!foreign ? opt('CodiceFiscale', b.taxCode) : '') +
    `<Anagrafica>${el('Denominazione', latin(b.name, 80))}</Anagrafica>` +
    '</DatiAnagrafici>' +
    sede(b) +
    '</CessionarioCommittente>' +
    '</FatturaElettronicaHeader>';

  const lines = d.lines
    .map(
      (l, i) =>
        '<DettaglioLinee>' +
        el('NumeroLinea', String(i + 1)) +
        el('Descrizione', latin(l.description, 1000) || '-') +
        el('Quantita', `${l.quantity}.00`) +
        el('PrezzoUnitario', amount(l.unitPriceCents)) +
        el('PrezzoTotale', amount(lineTotal(l))) +
        el('AliquotaIVA', rate(l.vatRate)) +
        opt('Natura', l.vatRate === 0 ? l.natura : null) +
        '</DettaglioLinee>',
    )
    .join('');
  const summary = s.groups
    .map(
      (g) =>
        '<DatiRiepilogo>' +
        el('AliquotaIVA', rate(g.vatRate)) +
        opt('Natura', g.vatRate === 0 ? g.natura : null) +
        el('ImponibileImporto', amount(g.taxableCents)) +
        el('Imposta', amount(g.vatCents)) +
        (g.vatRate > 0 ? el('EsigibilitaIVA', d.splitPayment ? 'S' : 'I') : '') +
        (g.vatRate === 0 && g.legalRef ? el('RiferimentoNormativo', latin(g.legalRef, 100)) : '') +
        '</DatiRiepilogo>',
    )
    .join('');
  const payment = d.paymentMethod
    ? '<DatiPagamento>' +
      el('CondizioniPagamento', 'TP02') +
      '<DettaglioPagamento>' +
      el('ModalitaPagamento', d.paymentMethod) +
      opt('DataScadenzaPagamento', d.dueDate) +
      el('ImportoPagamento', amount(d.splitPayment ? s.taxableCents : s.totalCents)) +
      (d.paymentMethod === 'MP05' ? opt('IBAN', c.iban?.replace(/\s/g, '')) : '') +
      '</DettaglioPagamento>' +
      '</DatiPagamento>'
    : '';

  const body =
    '<FatturaElettronicaBody>' +
    '<DatiGenerali><DatiGeneraliDocumento>' +
    el('TipoDocumento', 'TD01') +
    el('Divisa', 'EUR') +
    el('Data', d.date) +
    el('Numero', d.number) +
    (d.bollo
      ? `<DatiBollo>${el('BolloVirtuale', 'SI')}${el('ImportoBollo', amount(BOLLO_CENTS))}</DatiBollo>`
      : '') +
    el('ImportoTotaleDocumento', amount(s.totalCents)) +
    (d.causale ? el('Causale', latin(d.causale, 200)) : '') +
    '</DatiGeneraliDocumento></DatiGenerali>' +
    `<DatiBeniServizi>${lines}${summary}</DatiBeniServizi>` +
    payment +
    '</FatturaElettronicaBody>';

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2" ' +
    'xmlns:ds="http://www.w3.org/2000/09/xmldsig#" versione="FPR12">' +
    header +
    body +
    '</p:FatturaElettronica>\n'
  );
}
