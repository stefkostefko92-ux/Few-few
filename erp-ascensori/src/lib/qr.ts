// QR кодове за импиантите — стикерът в машинното помещение.
//
// Техникът стои пред асансьора с телефон в ръка и мазни ръкавици. Всичко, което
// иска, е да види ТОЗИ импиант: историята му, сроковете, отворените ордини.
// Търсенето по матрикола в списък от 400 машини на телефон не е работещ отговор.
//
// Кодът сочи МАТРИКОЛАТА, не UUID-то. Три причини:
//   • матриколата е на табелката — при отлепен стикер човек я въвежда на ръка;
//   • UUID в URL е 36 знака шум, който прави кода по-гъст и по-труден за
//     сканиране върху лепенка с драскотини;
//   • стикерът преживява миграция на базата, а UUID-ите — не непременно.
//
// Изходът е PNG, не SVG — правилото на собственика „никога SVG“ (04.11.2026; и
// наличният — 27.11). Цели пиксели на модул: при печат CSS `image-rendering:
// pixelated` пази ръбовете остри на всякаква големина. Кодерът е тук (zlib на
// Node, без зависимост): сиво 8 бита, филтър 0 на ред.

import { deflateSync } from "node:zlib";
import qrcode from "qrcode-generator";

/**
 * Ниво на корекция на грешките.
 *
 * `M` (≈15 %) е компромисът за среда, в която стикерът се цапа и протрива, без
 * кодът да става прекалено гъст. `L` не преживява машинно помещение.
 */
const CORREZIONE = "M" as const;

/** Типът се избира автоматично (0 = най-малкият, който побира данните). */
const TIPO_AUTO = 0;

export interface OpzioniQr {
  /** Размер на модула в пиксели. */
  modulo?: number;
  /** Тиха зона в МОДУЛИ. Под 4 много четци не хващат кода. */
  margine?: number;
}

const CRC_TABELLA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABELLA[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function blocco(tipo: string, dati: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(dati.length);
  const corpo = Buffer.concat([Buffer.from(tipo, "latin1"), dati]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corpo));
  return Buffer.concat([len, corpo, crc]);
}

/**
 * QR като PNG (сиво, 8 бита). `modulo` е в пиксели — по подразбиране 8, което
 * за типичния код от ~33 модула дава ~330 px: остър стикер от 3 см при 300 dpi.
 */
export function qrPng(dati: string, opzioni: OpzioniQr = {}): Buffer {
  if (!dati) throw new Error("QR: dati vuoti");
  const modulo = opzioni.modulo ?? 8;
  const margine = opzioni.margine ?? 4;

  const qr = qrcode(TIPO_AUTO, CORREZIONE);
  qr.addData(dati);
  qr.make();

  const conteggio = qr.getModuleCount();
  const lato = (conteggio + margine * 2) * modulo;
  const riga = lato + 1; // байт за филтъра в началото на всеки ред
  const grezzo = Buffer.alloc(riga * lato, 0xff);
  for (let y = 0; y < lato; y++) {
    grezzo[y * riga] = 0;
    const r = Math.floor(y / modulo) - margine;
    if (r < 0 || r >= conteggio) continue;
    for (let c = 0; c < conteggio; c++) {
      if (!qr.isDark(r, c)) continue;
      const x0 = y * riga + 1 + (c + margine) * modulo;
      grezzo.fill(0, x0, x0 + modulo);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lato, 0);
  ihdr.writeUInt32BE(lato, 4);
  ihdr[8] = 8; // бита на канал
  ihdr[9] = 0; // сиво
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blocco("IHDR", ihdr),
    blocco("IDAT", deflateSync(grezzo)),
    blocco("IEND", Buffer.alloc(0)),
  ]);
}

/** QR като data URL за `<img>` — без вграден HTML. */
export function qrPngDataUrl(dati: string, opzioni: OpzioniQr = {}): string {
  return `data:image/png;base64,${qrPng(dati, opzioni).toString("base64")}`;
}

/**
 * Адресът, който стикерът носи.
 *
 * АБСОЛЮТЕН, защото телефонът чете кода извън браузър — относителен път няма
 * към какво да се отнесе. Базата идва от конфигурацията, не от заявката:
 * `Host` хедърът се подправя, а сгрешена база значи стикери, водещи към чужд
 * сървър, залепени по четиристотин асансьора.
 */
export function urlImpianto(base: string, matricola: string): string {
  return `${base.replace(/\/+$/, "")}/i/${encodeURIComponent(matricola)}`;
}

/** Публичната база от конфигурацията; при липса — относително (само за dev). */
export function basePubblica(): string {
  return (process.env.APP_URL ?? "").replace(/\/+$/, "");
}
