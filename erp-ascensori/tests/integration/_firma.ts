// Истински PNG „от платното“ за тестовете на подписа (docs/spec/rapporto-intervento.md, т. 4): хешът е върху
// пикселите, затова фалшив PNG (само магическите байтове) вече не минава.

import { deflateSync, crc32 } from "node:zlib";

function blocco(tipo: string, dati: Buffer): Buffer {
  const t = Buffer.from(tipo, "latin1");
  const l = Buffer.alloc(4);
  l.writeUInt32BE(dati.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc32(Buffer.concat([t, dati])));
  return Buffer.concat([l, t, dati, c]);
}

/** Различна драсканица за всяко `seme`; `livello` и `testo` прекодират СЪЩИТЕ пиксели. */
export function firma(
  seme: number,
  o: { livello?: number; testo?: string } = {},
) {
  const L = 120;
  const H = 40;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(L, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const grezzo = Buffer.alloc(H * (L * 4 + 1));
  let x = 5;
  let y = 20;
  let r = seme * 7919 + 13;
  for (let i = 0; i < 400; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    x = Math.min(
      L - 1,
      Math.max(0, x + ((r >> 4) % 3) - 1 + (i % 3 === 0 ? 1 : 0)),
    );
    y = Math.min(H - 1, Math.max(0, y + ((r >> 8) % 3) - 1));
    grezzo.set([17, 24, 39, 255], y * (L * 4 + 1) + 1 + x * 4);
  }
  const parti = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blocco("IHDR", ihdr),
    ...(o.testo
      ? [blocco("tEXt", Buffer.from(`Comment\0${o.testo}`, "latin1"))]
      : []),
    blocco("IDAT", deflateSync(grezzo, { level: o.livello ?? 0 })),
    blocco("IEND", Buffer.alloc(0)),
  ];
  return `data:image/png;base64,${Buffer.concat(parti).toString("base64")}`;
}

let seme = Math.floor(Math.random() * 1e6);
/** Подпис, който още никой не е ползвал. */
export const nuovaFirma = () => firma(++seme);
