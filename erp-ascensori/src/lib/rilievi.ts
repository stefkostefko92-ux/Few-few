// Връзката с Rilievi Impianti (docs/spec/rilievi.md) — ЧИСТО: адресът,
// ключът, формата на отговора, изборът на картата и разликите. Заявките и
// записът са в `rilievi-db.ts`.

import { z } from "zod";

export const RILIEVI_URL_PREDEFINITO = "https://rilievi.carbonstealth.eu";
/** Целта на шифроването на ключа (HKDF) — смяната ѝ обезсилва записаните. */
export const SCOPO_CHIAVE_RILIEVI = "rilievi-api-v1";

const LOCALE = new Set(["localhost", "127.0.0.1"]);

/**
 * Адресът от средата: `https`, или `http` само за localhost (тестовете).
 * Непознат/грешен → `null` (функцията е изключена), не „поправен“ адрес.
 */
export function urlRilievi(
  v: string | undefined = process.env.RILIEVI_URL,
): string | null {
  if (v === undefined || v.trim() === "") return RILIEVI_URL_PREDEFINITO;
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    return null;
  }
  const ok =
    u.protocol === "https:" ||
    (u.protocol === "http:" && LOCALE.has(u.hostname));
  return ok ? u.origin : null;
}

/** Форматът на ключа на Rilievi: `rk_<12 знака>_<43 знака base64url>`. */
export function chiaveRilieviValida(v: string): boolean {
  return /^rk_[a-z0-9]{12}_[A-Za-z0-9_-]{43}$/.test(v);
}

/** Каквото се показва: префиксът, никога тайната. */
export function prefissoChiave(v: string): string {
  return `${v.slice(0, 16)}…`;
}

export function normalizzaMatricola(v: string | null | undefined): string {
  return (v ?? "").replace(/\s+/g, "").toUpperCase();
}

export const linkRicerca = (url: string, matricola: string) =>
  `${url}/schede?q=${encodeURIComponent(matricola)}`;
export const linkScheda = (url: string, id: string) =>
  `${url}/schede/${encodeURIComponent(id)}`;

/** Етап 2: нов оглед в Rilievi с попълнени матрикула и адрес (нищо не се записва там до „Salva“). */
/** Данните на импианта, с които се отваря нов оглед в Rilievi. */
export interface DatiNuovoRilievo {
  matricola: string;
  indirizzo?: string | null;
  marca?: string | null;
  portata?: number | null;
  persone?: number | null;
  fermate?: number | null;
  anno?: number | null;
}

/**
 * Нов оглед в Rilievi с попълнените данни (етап 2: матрикула и адрес; етап 3,
 * път A: и техническите). Имената са тези на ФОРМАТА в Rilievi — същата
 * съответствие като `CAMPI_RILIEVO` в обратната посока. Само връзка: нищо не
 * се праща към Rilievi и нищо не се записва там до „Salva“; затова не иска
 * ключ. Празно, нецяло или отрицателно число не тръгва.
 */
export function linkNuovoRilievo(url: string, d: DatiNuovoRilievo): string {
  const q = new URLSearchParams({ matricola: d.matricola });
  const testi: [string, string | null | undefined][] = [
    ["indirizzo", d.indirizzo],
    ["marca", d.marca],
  ];
  for (const [k, v] of testi) if (v?.trim()) q.set(k, v.trim());
  const numeri: [string, number | null | undefined][] = [
    ["portataKg", d.portata],
    ["capienzaPersone", d.persone],
    ["fermate", d.fermate],
    ["annoInstallazione", d.anno],
  ];
  for (const [k, v] of numeri)
    if (typeof v === "number" && Number.isInteger(v) && v >= 0)
      q.set(k, String(v));
  return `${url}/schede/nuova?${q}`;
}

/** Отговорът на `GET /api/v1/schede` — недоверен вход. */
export const elencoSchedeSchema = z.object({
  totale: z.number().int().min(0),
  pagina: z.number().int().optional(),
  pagine: z.number().int().optional(),
  schede: z
    .array(
      z.object({
        id: z.string().max(60),
        matricola: z.string().max(80).nullable(),
        indirizzo: z.string().max(300).nullable().optional(),
        marca: z.string().max(200).nullable().optional(),
        data: z.string().max(40).nullable().optional(),
        aggiornataIl: z.string().max(40),
      }),
    )
    .max(200),
});

/** Отговорът на `GET /api/v1/schede/:id`. */
export const schedaSchema = z.object({
  id: z.string().max(60),
  data: z.string().max(40).nullable().optional(),
  aggiornataIl: z.string().max(40).optional(),
  campi: z.record(z.string(), z.unknown()),
});

/** Точното съвпадение по матрикула; при няколко — най-скоро обновената. */
export function scegliScheda(
  righe: readonly {
    id: string;
    matricola: string | null;
    aggiornataIl: string;
  }[],
  matricola: string,
): { id: string; altre: number } | null {
  const m = normalizzaMatricola(matricola);
  const pari = righe
    .filter((r) => m !== "" && normalizzaMatricola(r.matricola) === m)
    .sort((a, b) => b.aggiornataIl.localeCompare(a.aggiornataIl));
  return pari.length ? { id: pari[0].id, altre: pari.length - 1 } : null;
}

type Converti = (v: unknown) => string | number | null;
const testo: Converti = (v) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null;
const intero =
  (min: number, max: number): Converti =>
  (v) => {
    const n =
      typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };

/** Полетата, които огледът знае по-добре: импиант ← карта на Rilievi. */
export const CAMPI_RILIEVO: {
  campo: string;
  etichetta: string;
  origine: string;
  converti: Converti;
}[] = [
  { campo: "marca", etichetta: "Marca", origine: "marca", converti: testo },
  {
    campo: "portata",
    etichetta: "Portata (kg)",
    origine: "portataKg",
    converti: intero(0, 100_000),
  },
  {
    campo: "persone",
    etichetta: "Persone",
    origine: "capienzaPersone",
    converti: intero(0, 200),
  },
  {
    campo: "fermate",
    etichetta: "Fermate",
    origine: "fermate",
    converti: intero(0, 300),
  },
  {
    campo: "anno",
    etichetta: "Anno",
    origine: "annoInstallazione",
    converti: intero(1900, 2100),
  },
  {
    campo: "indirizzo",
    etichetta: "Indirizzo",
    origine: "indirizzo",
    converti: testo,
  },
];

const confronto = (v: unknown) =>
  v === null || v === undefined ? "" : String(v).trim().toLowerCase();

/**
 * Разликите за показване: само където огледът има стойност и тя е различна
 * (без оглед на регистъра и интервалите).
 */
export function differenzeRilievo(
  impianto: Record<string, unknown>,
  campi: Record<string, unknown>,
): { campo: string; etichetta: string; attuale: string; rilievo: string }[] {
  const out = [];
  for (const c of CAMPI_RILIEVO) {
    const r = c.converti(campi[c.origine]);
    if (r === null) continue;
    if (confronto(impianto[c.campo]) === confronto(r)) continue;
    out.push({
      campo: c.campo,
      etichetta: c.etichetta,
      attuale:
        impianto[c.campo] === null || impianto[c.campo] === undefined
          ? ""
          : String(impianto[c.campo]),
      rilievo: String(r),
    });
  }
  return out;
}

/** Стойностите за запис — само избраните полета, само валидните. */
export function valoriDaApplicare(
  campi: Record<string, unknown>,
  scelti: readonly string[],
): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const c of CAMPI_RILIEVO) {
    if (!scelti.includes(c.campo)) continue;
    const v = c.converti(campi[c.origine]);
    if (v !== null) out[c.campo] = v;
  }
  return out;
}
