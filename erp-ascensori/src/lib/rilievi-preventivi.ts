// Офертата от Rilievi → гестионала (docs/spec/rilievi.md, етап 2). Чисто:
// схемите на отговора (недоверен вход, с таваните на Rilievi), преводът на
// редовете ТОЧНО до цент, сверката на сборовете, двата отпечатъка и
// бележката. Базата и заявките — в `rilievi-preventivi-db.ts`.
//
// Сметката е ЕДНА и съща в двата продукта (прегледът на плана я провери):
// ред = количество × цена, после отстъпката, всяко закръглено веднъж,
// половината — нагоре; ДДС-то — веднъж на ставка. Ред, който гестионалът
// може да запише като е (количество до 2 десетични, без отстъпка), се
// записва като е; иначе — 1 × облагаемото на реда, а количеството, цената и
// отстъпката се казват в описанието. Така сумата е същата до цент, а
// сборовете се сверяват и при разлика нищо не се записва.

import { createHash } from "node:crypto";
import { z } from "zod";
import { conLimiteImporto, voceSchema } from "@/lib/entities";
import { fromCents, toCents, totaliDaRiepilogo } from "@/lib/totals";

/** Решение на собственика (2026-12-02): внасят се изпратените и приетите. */
export const STATI_IMPORTABILI = ["INVIATO", "ACCETTATO"] as const;
export const importabile = (stato: string) =>
  (STATI_IMPORTABILI as readonly string[]).includes(stato);

/** Кое потвърждение отговаря на кой статус в Rilievi. */
export const ESITO_DA_RILIEVI = {
  APPROVATO: "ACCETTATO",
  RIFIUTATO: "RIFIUTATO",
} as const;
export type EsitoRilievi = keyof typeof ESITO_DA_RILIEVI;

// Таваните на Rilievi (rilievi/src/preventivi/importi.ts, form.ts): по-голямото
// е грешка или подправен отговор, не оферта.
const intero = (max: number, min = 0) => z.number().int().min(min).max(max);
const testo = (max: number) => z.string().max(max);

const rigaSchema = z
  .object({
    codice: testo(30).nullable(),
    descrizione: z.string().min(1).max(300),
    unita: testo(12).nullable(),
    quantita: intero(100_000_000, 1),
    prezzo: intero(1_000_000_000),
    sconto: intero(10_000),
    iva: z.union([z.literal(22), z.literal(10), z.literal(4)]),
  })
  .strict();
export type RigaRilievi = z.infer<typeof rigaSchema>;

const MAX_TOTALE = 2_147_483_647;
const STATI = z.enum(["INVIATO", "ACCETTATO", "RIFIUTATO", "BOZZA"]);
const giorno = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const istante = z.string().datetime();

/** Отговорът на `GET /api/v1/preventivi/:id`. */
export const preventivoRilieviSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{20,40}$/),
  numero: intero(10_000_000, 1),
  data: giorno,
  validitaGiorni: intero(365, 1),
  stato: STATI,
  statoIl: istante.nullable(),
  aggiornatoIl: istante,
  cliente: z.object({
    nome: z.string().min(1).max(200),
    indirizzo: testo(300).nullable(),
    piva: testo(20).nullable(),
    email: testo(254).nullable(),
  }),
  oggetto: z.string().min(1).max(300),
  impianto: testo(300).nullable(),
  scheda: z
    .object({ id: z.string().max(60), matricola: testo(80).nullable() })
    .nullable(),
  righe: z.array(rigaSchema).min(1).max(100),
  note: testo(4000).nullable(),
  condizioni: testo(2000).nullable(),
  imponibile: intero(MAX_TOTALE),
  imposta: intero(MAX_TOTALE),
  totale: intero(MAX_TOTALE),
});
export type PreventivoRilievi = z.infer<typeof preventivoRilieviSchema>;

/** Отговорът на `GET /api/v1/preventivi`. */
export const elencoPreventiviRilieviSchema = z.object({
  totale: intero(10_000_000),
  pagina: intero(10_000, 1),
  pagine: intero(100_000, 1),
  preventivi: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z0-9]{20,40}$/),
        numero: intero(10_000_000, 1),
        data: giorno,
        cliente: testo(200),
        oggetto: testo(300),
        totale: intero(MAX_TOTALE),
        stato: STATI,
        statoIl: istante.nullable(),
        scheda: z.string().max(60).nullable(),
        aggiornatoIl: istante,
      }),
    )
    .max(200),
});

/** a × b / d, половината — нагоре (стойностите са ≥ 0), в BigInt. */
function mulDiv(a: number, b: number, d: number): number {
  const num = BigInt(a) * BigInt(b);
  const den = BigInt(d);
  return Number((num * 2n + den) / (den * 2n));
}

/** Облагаемото на реда в центове — дума по дума като в Rilievi. */
export function imponibileRigaRilievi(r: {
  quantita: number;
  prezzo: number;
  sconto: number;
}): number {
  const lordo = mulDiv(r.quantita, r.prezzo, 1000);
  return lordo - mulDiv(lordo, r.sconto, 10_000);
}

const nf = (decimali: number) =>
  new Intl.NumberFormat("it-IT", {
    minimumFractionDigits: decimali,
    maximumFractionDigits: decimali === 0 ? 3 : decimali,
  });
const quantitaIt = (millesimi: number) => nf(0).format(millesimi / 1000);
const euroIt = (cent: number) => `${nf(2).format(cent / 100)} €`;
const scontoIt = (centesimi: number) =>
  `${new Intl.NumberFormat("it-IT", { maximumFractionDigits: 2 }).format(centesimi / 100)} %`;

/** Описанието в гестионала е до 300 знака: съкращава се ТЕКСТЪТ, не числата. */
const MAX_DESCRIZIONE = 300;
function descrizioneVoce(r: RigaRilievi, dettaglio: string): string {
  const prefisso = r.codice ? `[${r.codice}] ` : "";
  const spazio = MAX_DESCRIZIONE - prefisso.length - dettaglio.length;
  const testo =
    r.descrizione.length <= spazio
      ? r.descrizione
      : `${r.descrizione.slice(0, Math.max(0, spazio - 1))}…`;
  return `${prefisso}${testo}${dettaglio}`;
}

export interface VoceImportata {
  descrizione: string;
  quantita: string;
  prezzoUnitario: string;
  aliquotaIva: string;
}

/** Редовете на Rilievi → редовете на гестионала, точно до цент. */
export function vociDaRilievi(righe: readonly RigaRilievi[]): VoceImportata[] {
  return righe.map((r) => {
    const aliquotaIva = fromCents(r.iva * 100);
    if (r.quantita % 10 === 0 && r.sconto === 0)
      return {
        descrizione: descrizioneVoce(r, r.unita ? ` (${r.unita})` : ""),
        quantita: fromCents(r.quantita / 10),
        prezzoUnitario: fromCents(r.prezzo),
        aliquotaIva,
      };
    const unita = r.unita ? ` ${r.unita}` : "";
    const sconto = r.sconto ? ` − sconto ${scontoIt(r.sconto)}` : "";
    return {
      descrizione: descrizioneVoce(
        r,
        ` — ${quantitaIt(r.quantita)}${unita} × ${euroIt(r.prezzo)}${sconto}`,
      ),
      quantita: "1.00",
      prezzoUnitario: fromCents(imponibileRigaRilievi(r)),
      aliquotaIva,
    };
  });
}

/** Сборовете на превода (както гестионалът ги смята) = сборовете на Rilievi. */
export function totaliCoincidono(
  voci: readonly VoceImportata[],
  t: { imponibile: number; imposta: number; totale: number },
): boolean {
  const g = totaliDaRiepilogo([...voci]);
  return (
    toCents(g.totaleNetto) === t.imponibile &&
    toCents(g.totaleIva) === t.imposta &&
    toCents(g.totaleLordo) === t.totale
  );
}

/**
 * Защо офертата не може да влезе (или null). Всеки преведен ред минава през
 * СЪЩАТА схема като ръчно въведения — таванът на гестионала (до 999 999 на
 * единица) е по-тесен от този на Rilievi.
 */
export function problemaImportazione(det: PreventivoRilievi): string | null {
  if (!importabile(det.stato))
    return "Si importano solo i preventivi inviati o accettati in Rilievi";
  const voci = vociDaRilievi(det.righe);
  const schema = conLimiteImporto(voceSchema);
  if (voci.some((v) => !schema.safeParse(v).success))
    return "Una riga supera i limiti del gestionale (al massimo 999.999 per quantità e prezzo): nulla è stato importato";
  if (!totaliCoincidono(voci, det))
    return "I totali non coincidono con quelli di Rilievi: nulla è stato importato";
  return null;
}

const sha = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");

/**
 * Отпечатъкът на офертата в Rilievi: всичко, което клиентът е видял и приел —
 * номер, ден, валидност, клиент, предмет, уредба, редове, бележки, условия,
 * сборове. БЕЗ статуса, датите му и картата: иначе внесената „Inviato“, приета
 * после, никога не би се потвърдила (прегледът на плана).
 */
export function improntaRilievi(d: PreventivoRilievi): string {
  return sha([
    "rilievi/preventivo/v1",
    d.numero,
    d.data,
    d.validitaGiorni,
    [d.cliente.nome, d.cliente.indirizzo, d.cliente.piva, d.cliente.email],
    d.oggetto,
    d.impianto,
    d.righe.map((r) => [
      r.codice,
      r.descrizione,
      r.unita,
      r.quantita,
      r.prezzo,
      r.sconto,
      r.iva,
    ]),
    d.note,
    d.condizioni,
    d.imponibile,
    d.imposta,
    d.totale,
  ]);
}

type Numero = string | number | { toString(): string };

/**
 * Отпечатъкът на внесената оферта В ГЕСТИОНАЛА: заглавието (предмет,
 * описание, бележка, валидност) и редовете по реда им. Връзките (импиант,
 * администратор) не влизат — те са вътрешни и офисът може да ги поправи.
 */
export function improntaErp(p: {
  oggetto: string;
  descrizione: string | null;
  note: string | null;
  validitaGiorni: number;
  voci: readonly {
    descrizione: string;
    quantita: Numero;
    prezzoUnitario: Numero;
    aliquotaIva: Numero;
    ordine: number;
  }[];
}): string {
  const c = (v: Numero) => toCents(String(v));
  return sha([
    "erp/preventivo-importato/v1",
    p.oggetto,
    p.descrizione,
    p.note,
    p.validitaGiorni,
    [...p.voci]
      .sort((a, b) => a.ordine - b.ordine)
      .map((v) => [
        v.descrizione,
        c(v.quantita),
        c(v.prezzoUnitario),
        c(v.aliquotaIva),
      ]),
  ]);
}

const giornoIt = (iso: string) => iso.split("-").reverse().join("/");
const giornoRoma = (istanteIso: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(istanteIso));

/** Текстовете в гестионала са до 2000 знака: по-дългото се казва, не се реже тихо. */
export const MAX_TESTO = 2000;
const TAGLIO = "… (testo completo in Rilievi)";
export function taglia(v: string, max = MAX_TESTO): string {
  return v.length <= max ? v : `${v.slice(0, max - TAGLIO.length)}${TAGLIO}`;
}

/**
 * Бележката на внесената оферта: откъде е, клиентът (без имейла — не служи
 * в гестионала; минимизация), условията, кога е приета.
 */
export function notaImportazione(d: PreventivoRilievi): string {
  const cliente = [
    d.cliente.nome,
    d.cliente.indirizzo,
    d.cliente.piva ? `P. IVA/CF ${d.cliente.piva}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return taglia(
    [
      `Da Rilievi Impianti: preventivo n. ${d.numero} del ${giornoIt(d.data)}`,
      `Cliente: ${cliente}`,
      d.stato === "ACCETTATO" && d.statoIl
        ? `Accettato in Rilievi il ${giornoIt(giornoRoma(d.statoIl))}`
        : null,
      d.condizioni ? `Condizioni: ${d.condizioni}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );
}

/**
 * Валидността в гестионала свършва в СЪЩИЯ ден като в Rilievi (денят на
 * офертата + дните ѝ), броено от днес по Рим; поне 1, най-много 365.
 */
export function giorniValidita(d: PreventivoRilievi, oggi: Date): number {
  const utc = (s: string) => {
    const [a, m, g] = s.split("-").map(Number);
    return Date.UTC(a, m - 1, g);
  };
  const fine = utc(d.data) + d.validitaGiorni * 86_400_000;
  const resto = Math.round(
    (fine - utc(giornoRoma(oggi.toISOString()))) / 86_400_000,
  );
  return Math.min(365, Math.max(1, resto));
}

/**
 * Кога е решено в Rilievi — недоверено: между деня на офертата и сега, иначе
 * null (отговорът не е валиден).
 */
export function dataDecisione(d: PreventivoRilievi, ora: Date): Date | null {
  if (!d.statoIl) return null;
  const t = new Date(d.statoIl);
  return giornoRoma(d.statoIl) >= d.data && t.getTime() <= ora.getTime()
    ? t
    : null;
}
