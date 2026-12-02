// Подписът като пиксели (docs/spec/rapporto-intervento.md, т. 4). Чисто, без зависимост.
//
// ЗАЩО ПИКСЕЛИТЕ, А НЕ БАЙТОВЕТЕ. Хеш на файла се заобикаля с прекодиране: друга степен на компресия или добавен
// tEXt блок дават същата картина с друг SHA-256 (Разбивача, 2 декември 2026 — пуснато). Тук хешът е върху маската на
// нарисуваното — непрозрачните тъмни пиксели, изрязани до правоъгълника им: прекодиран, с метаданни, преместен по
// платното или на бял фон подписът е СЪЩИЯТ. Преначертан или мащабиран минава — това е границата, казана в спецификацията.
//
// Файлът е НЕДОВЕРЕН: приема се само това, което платното дава (PNG, 8 бита, без interlace, до MAX_LARGHEZZA ×
// MAX_ALTEZZA); размерите се проверяват ПРЕДИ разархивирането, а то е с таван точно колкото обявените размери.

import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";

export const MAX_LARGHEZZA = 2000;
export const MAX_ALTEZZA = 1000;

const MAGICO = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Каналите по вида цвят: сиво, RGB, сиво + алфа, RGBA. Палитрата не идва от платното. */
const CANALI: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };
/** Пиксел е мастило, когато е поне наполовина непрозрачен и по-тъмен от този праг (0–255). */
const SOGLIA_ALFA = 128;
const SOGLIA_LUCE = 200;

const FORMATO = "Formato della firma non valido";
const ASSENTE = "Firma assente: firmare nello spazio indicato";

export type EsitoPixel =
  | { ok: true; larghezza: number; altezza: number; hash: string }
  | { ok: false; errore: string };

const no = (errore: string): EsitoPixel => ({ ok: false, errore });

interface Blocchi {
  ihdr: Buffer;
  idat: Buffer;
}

/** IHDR и слепените IDAT; всичко друго (tEXt, eXIf…) се прескача. Повреден или незавършен файл — null. */
function blocchi(b: Buffer): Blocchi | null {
  if (b.length < 8 || MAGICO.some((v, i) => b[i] !== v)) return null;
  let pos = 8;
  let ihdr: Buffer | null = null;
  const idat: Buffer[] = [];
  while (pos + 12 <= b.length) {
    const lung = b.readUInt32BE(pos);
    const tipo = b.toString("latin1", pos + 4, pos + 8);
    const fine = pos + 8 + lung;
    if (fine + 4 > b.length) return null;
    const dati = b.subarray(pos + 8, fine);
    if (tipo === "IEND")
      return ihdr && idat.length ? { ihdr, idat: Buffer.concat(idat) } : null;
    if (tipo === "IHDR") ihdr = dati;
    else if (tipo === "IDAT") idat.push(dati);
    pos = fine + 4;
  }
  return null;
}

/** Предиктор на Paeth (PNG, филтър 4). */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Редовете без филтрите; непознат филтър — null. */
function senzaFiltri(
  raw: Buffer,
  altezza: number,
  riga: number,
  canali: number,
): Buffer | null {
  const pix = Buffer.alloc(altezza * riga);
  for (let y = 0; y < altezza; y++) {
    const filtro = raw[y * (riga + 1)];
    if (filtro > 4) return null;
    const da = y * (riga + 1) + 1;
    const qui = y * riga;
    const su = (y - 1) * riga;
    for (let i = 0; i < riga; i++) {
      const x = raw[da + i];
      const a = i >= canali ? pix[qui + i - canali] : 0;
      const b = y > 0 ? pix[su + i] : 0;
      const c = y > 0 && i >= canali ? pix[su + i - canali] : 0;
      const predetto = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filtro];
      pix[qui + i] = (x + predetto) & 0xff;
    }
  }
  return pix;
}

/** Чете подписа от платното и връща хеша на нарисуваното. */
export function leggiFirmaPng(b: Buffer): EsitoPixel {
  const bl = blocchi(b);
  if (!bl || bl.ihdr.length !== 13) return no(FORMATO);
  const larghezza = bl.ihdr.readUInt32BE(0);
  const altezza = bl.ihdr.readUInt32BE(4);
  const [profondita, tipo, compressione, filtroMetodo, interlace] =
    bl.ihdr.subarray(8, 13);
  const canali = CANALI[tipo];
  if (
    !larghezza ||
    !altezza ||
    larghezza > MAX_LARGHEZZA ||
    altezza > MAX_ALTEZZA ||
    profondita !== 8 ||
    !canali ||
    compressione !== 0 ||
    filtroMetodo !== 0 ||
    interlace !== 0
  )
    return no(FORMATO);

  const riga = larghezza * canali;
  const atteso = altezza * (riga + 1);
  let raw: Buffer;
  try {
    // Таванът — точно обявените размери: „бомба“ спира тук, не в паметта.
    raw = inflateSync(bl.idat, { maxOutputLength: atteso });
  } catch {
    return no(FORMATO);
  }
  if (raw.length !== atteso) return no(FORMATO);
  const pix = senzaFiltri(raw, altezza, riga, canali);
  if (!pix) return no(FORMATO);

  const inchiostro = (x: number, y: number): boolean => {
    const p = y * riga + x * canali;
    const alfa = tipo === 6 ? pix[p + 3] : tipo === 4 ? pix[p + 1] : 255;
    const luce =
      tipo === 2 || tipo === 6
        ? 0.299 * pix[p] + 0.587 * pix[p + 1] + 0.114 * pix[p + 2]
        : pix[p];
    return alfa >= SOGLIA_ALFA && luce < SOGLIA_LUCE;
  };

  let x0 = larghezza;
  let y0 = altezza;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < altezza; y++)
    for (let x = 0; x < larghezza; x++)
      if (inchiostro(x, y)) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  if (x1 < 0) return no(ASSENTE);

  // Маската, изрязана до нарисуваното: бит на пиксел, редовете — до цял байт.
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const perRiga = Math.ceil(w / 8);
  const maschera = Buffer.alloc(h * perRiga);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (inchiostro(x0 + x, y0 + y))
        maschera[y * perRiga + (x >> 3)] |= 0x80 >> (x & 7);
  const hash = createHash("sha256")
    .update(`erp/firma/pixel/v1\n${w}x${h}\n`)
    .update(maschera)
    .digest("hex");
  return { ok: true, larghezza, altezza, hash };
}
