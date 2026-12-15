// Excel (.xlsx) за „Importa dati“ (docs/spec/importazione.md) — без
// зависимост. Файлът е недоверен ZIP с XML вътре: четат се САМО работната
// книга, връзките ѝ, споделените низове и първият лист.
//
// ЗАЩО НА РЪКА. Библиотеките за Excel носят формули, стилове, макроси и
// десетки транзитивни зависимости — за да прочетем таблица със стойности.
// Тук: централната директория на ZIP, `inflateRaw` от Node с таван на изхода
// (бомбата спира по време на разархивирането, не след него) и XML, четен
// линейно с `indexOf` — урокът от квитанциите на SDI (lazy regex върху
// недоверен XML е квадратичен).

import { inflateRawSync } from "node:zlib";
import { MASSIMO_RIGHE_IMPORT } from "@/lib/importazione";

export const LIMITI_XLSX = {
  /** Записи в архива: книга с няколко листа има десетина. */
  voci: 200,
  /** Разархивирано общо (байтове) — таванът на бомбата. */
  decompressi: 20_000_000,
  /** Колони, които се четат — над тях клетката се пропуска. */
  colonne: 100,
} as const;

export type EsitoXlsx =
  | { ok: true; righe: string[][]; numeri: number[] }
  | { ok: false; motivo: string };

interface Voce {
  metodo: number;
  compressa: number;
  dimensione: number;
  offset: number;
}

const NON_VALIDO = "Il file non è un file Excel (.xlsx) valido";
const TROPPO_GRANDE = "File Excel troppo grande una volta decompresso";

class Rifiuto extends Error {}

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function centrale(b: Uint8Array): Map<string, Voce> {
  // Краят на централната директория: последните 22 байта + коментар до 64 KB.
  let fine = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65_535); i--)
    if (u32(b, i) === 0x06054b50) {
      fine = i;
      break;
    }
  if (fine < 0) throw new Rifiuto(NON_VALIDO);
  const n = u16(b, fine + 10);
  if (n > LIMITI_XLSX.voci)
    throw new Rifiuto("File Excel non valido (troppi elementi)");
  let p = u32(b, fine + 16);
  const voci = new Map<string, Voce>();
  let totale = 0;
  for (let k = 0; k < n; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50)
      throw new Rifiuto(NON_VALIDO);
    const lNome = u16(b, p + 28);
    const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + lNome));
    const v: Voce = {
      metodo: u16(b, p + 10),
      compressa: u32(b, p + 20),
      dimensione: u32(b, p + 24),
      offset: u32(b, p + 42),
    };
    totale += v.dimensione;
    if (totale > LIMITI_XLSX.decompressi) throw new Rifiuto(TROPPO_GRANDE);
    voci.set(nome, v);
    p += 46 + lNome + u16(b, p + 30) + u16(b, p + 32);
  }
  return voci;
}

function estrai(b: Uint8Array, v: Voce, budget: { resto: number }): string {
  const o = v.offset;
  if (o + 30 > b.length || u32(b, o) !== 0x04034b50)
    throw new Rifiuto(NON_VALIDO);
  const inizio = o + 30 + u16(b, o + 26) + u16(b, o + 28);
  if (inizio + v.compressa > b.length) throw new Rifiuto(NON_VALIDO);
  const dati = b.subarray(inizio, inizio + v.compressa);
  let out: Uint8Array;
  if (v.metodo === 0) out = dati;
  else if (v.metodo === 8) {
    try {
      // Таванът важи ПО ВРЕМЕ на разархивирането: обявеният размер в
      // директорията може да лъже.
      out = inflateRawSync(dati, { maxOutputLength: budget.resto });
    } catch (e) {
      throw new Rifiuto(e instanceof RangeError ? TROPPO_GRANDE : NON_VALIDO);
    }
  } else throw new Rifiuto("Compressione del file Excel non supportata");
  budget.resto -= out.length;
  if (budget.resto < 0) throw new Rifiuto(TROPPO_GRANDE);
  const testo = new TextDecoder().decode(out);
  if (/<!DOCTYPE|<!ENTITY/i.test(testo))
    throw new Rifiuto("File con DTD non accettato");
  return testo;
}

const ENTITA: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

function decodifica(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/g, (m, e) => {
    if (e[0] !== "#") return ENTITA[e] ?? m;
    const cp =
      e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
  });
}

/** Стойността на атрибут в отварящ таг (без регулярен израз върху файла). */
function attributo(tag: string, nome: string): string | null {
  const i = tag.indexOf(` ${nome}="`);
  if (i < 0) return null;
  const a = i + nome.length + 3;
  const f = tag.indexOf('"', a);
  return f < 0 ? null : tag.slice(a, f);
}

/**
 * Обхожда елементите `<nome …>…</nome>` (или празните `<nome …/>`) в
 * `xml[da, a)`: подава отварящия таг и вътрешността. Линейно.
 */
function perOgni(
  xml: string,
  nome: string,
  fn: (tag: string, dentro: string) => void,
  da = 0,
  a = xml.length,
) {
  const apri = `<${nome}`;
  const chiudi = `</${nome}>`;
  let i = da;
  for (;;) {
    const s = xml.indexOf(apri, i);
    if (s < 0 || s >= a) return;
    const dopo = xml[s + apri.length];
    if (dopo !== " " && dopo !== ">" && dopo !== "/") {
      i = s + apri.length;
      continue;
    }
    const g = xml.indexOf(">", s);
    if (g < 0 || g >= a) return;
    const tag = xml.slice(s, g + 1);
    if (xml[g - 1] === "/") {
      fn(tag, "");
      i = g + 1;
      continue;
    }
    const f = xml.indexOf(chiudi, g + 1);
    if (f < 0 || f >= a) return;
    fn(tag, xml.slice(g + 1, f));
    i = f + chiudi.length;
  }
}

/** Текстът от всички `<t>` вътре (низ на части — „rich text“). */
function testi(xml: string): string {
  let out = "";
  perOgni(xml, "t", (_tag, dentro) => {
    out += dentro;
  });
  return decodifica(out);
}

function colonna(rif: string | null): number {
  if (!rif) return -1;
  let n = 0;
  for (const c of rif) {
    const v = c.charCodeAt(0);
    if (v < 65 || v > 90) break;
    n = n * 26 + (v - 64);
  }
  return n - 1;
}

function primoFoglio(voci: Map<string, Voce>, leggi: (n: string) => string) {
  const wb = voci.get("xl/workbook.xml");
  if (!wb) throw new Rifiuto(NON_VALIDO);
  let rid: string | null = null;
  perOgni(leggi("xl/workbook.xml"), "sheet", (tag) => {
    rid ??= attributo(tag, "r:id");
  });
  let percorso: string | null = null;
  if (rid && voci.has("xl/_rels/workbook.xml.rels"))
    perOgni(leggi("xl/_rels/workbook.xml.rels"), "Relationship", (tag) => {
      if (attributo(tag, "Id") === rid) {
        const t = attributo(tag, "Target") ?? "";
        percorso = t.startsWith("/") ? t.slice(1) : `xl/${t}`;
      }
    });
  const scelto = percorso ?? "xl/worksheets/sheet1.xml";
  if (!voci.has(scelto)) throw new Rifiuto("Foglio di lavoro non trovato");
  return scelto;
}

/** Първият лист като редове от клетки (текст); празните редове отпадат. */
export function leggiXlsx(b: Uint8Array): EsitoXlsx {
  try {
    const voci = centrale(b);
    const budget = { resto: LIMITI_XLSX.decompressi };
    const leggi = (n: string) => estrai(b, voci.get(n) as Voce, budget);
    const foglio = primoFoglio(voci, leggi);
    const condivise: string[] = [];
    if (voci.has("xl/sharedStrings.xml"))
      perOgni(leggi("xl/sharedStrings.xml"), "si", (_t, dentro) => {
        condivise.push(testi(dentro));
      });

    const righe: string[][] = [];
    const numeri: number[] = [];
    let larghezza = 0;
    let visti = 0;
    const troppe = `Troppe righe: massimo ${MASSIMO_RIGHE_IMPORT} per importazione`;
    perOgni(leggi(foglio), "row", (tag, dentro) => {
      // Лимитът — ПО ВРЕМЕ на обхождането: 20 MB повтарящ се XML иначе дава
      // стотици хиляди редове по 100 колони (≈ 1 GB памет) преди проверката.
      if (++visti > 10 * MASSIMO_RIGHE_IMPORT) throw new Rifiuto(troppe);
      const riga: string[] = [];
      perOgni(dentro, "c", (tag, cella) => {
        const col = colonna(attributo(tag, "r"));
        const idx = col >= 0 ? col : riga.length;
        if (idx >= LIMITI_XLSX.colonne) return;
        const tipo = attributo(tag, "t");
        let v = "";
        if (tipo === "inlineStr") v = testi(cella);
        else {
          let grezzo = "";
          perOgni(cella, "v", (_t, x) => {
            grezzo = x;
          });
          if (tipo === "s") v = condivise[Number(grezzo)] ?? "";
          else if (tipo === "e") v = "";
          else v = decodifica(grezzo);
        }
        while (riga.length < idx) riga.push("");
        riga[idx] = v.trim();
      });
      if (riga.some((x) => x !== "")) {
        // +1: заглавният ред.
        if (righe.length >= MASSIMO_RIGHE_IMPORT + 1) throw new Rifiuto(troppe);
        righe.push(riga);
        numeri.push(Number(attributo(tag, "r")) || visti);
        larghezza = Math.max(larghezza, riga.length);
      }
    });
    for (const r of righe) while (r.length < larghezza) r.push("");
    return { ok: true, righe, numeri };
  } catch (e) {
    if (e instanceof Rifiuto) return { ok: false, motivo: e.message };
    return { ok: false, motivo: NON_VALIDO };
  }
}
