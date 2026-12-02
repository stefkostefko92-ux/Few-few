// Подписът като пиксели (docs/spec/rapporto-intervento.md, т. 4 — находката F4 на Разбивача): хешът е върху
// нарисуваното, не върху байтовете на файла. Прекодиран PNG (друга компресия, добавени метаданни) или подпис,
// преместен по платното, е СЪЩИЯТ подпис; файл, който не е от платното, се отказва преди декодирането.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import {
  leggiFirmaPng,
  MAX_ALTEZZA,
  MAX_LARGHEZZA,
} from "@/lib/rapporto/firma-pixel";

// ── Помощни: истински PNG, сглобен тук ─────────────────────────────────────

const CRC = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();

function blocco(tipo: string, dati: Buffer): Buffer {
  const t = Buffer.from(tipo, "latin1");
  const l = Buffer.alloc(4);
  l.writeUInt32BE(dati.length);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(CRC(Buffer.concat([t, dati])));
  return Buffer.concat([l, t, dati, c]);
}

interface Opzioni {
  livello?: number;
  testo?: string;
  filtro?: number;
  tipoColore?: 0 | 2 | 4 | 6;
  profondita?: number;
  interlace?: number;
  /** IHDR, който твърди други размери от данните. */
  dichiara?: [number, number];
}

const CANALI = { 0: 1, 2: 3, 4: 2, 6: 4 } as const;

/** PNG l×h; `inchiostro(x, y)` — нарисуван ли е пикселът (тъмен, непрозрачен), иначе прозрачен/бял. */
function png(
  l: number,
  h: number,
  inchiostro: (x: number, y: number) => boolean,
  o: Opzioni = {},
): Buffer {
  const tipo = o.tipoColore ?? 6;
  const canali = CANALI[tipo];
  const filtro = o.filtro ?? 0;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(o.dichiara?.[0] ?? l, 0);
  ihdr.writeUInt32BE(o.dichiara?.[1] ?? h, 4);
  ihdr[8] = o.profondita ?? 8;
  ihdr[9] = tipo;
  ihdr[12] = o.interlace ?? 0;
  const righe: Buffer[] = [];
  let precedente = Buffer.alloc(l * canali);
  for (let y = 0; y < h; y++) {
    const riga = Buffer.alloc(l * canali);
    for (let x = 0; x < l; x++) {
      const si = inchiostro(x, y);
      const p = x * canali;
      if (tipo === 6) riga.set(si ? [17, 24, 39, 255] : [0, 0, 0, 0], p);
      else if (tipo === 4) riga.set(si ? [20, 255] : [0, 0], p);
      else if (tipo === 2) riga.set(si ? [17, 24, 39] : [255, 255, 255], p);
      else riga[p] = si ? 20 : 255;
    }
    // Филтър 2 (Up): разликата с горния ред — декодерът трябва да го върне.
    const dati =
      filtro === 2
        ? Buffer.from(riga.map((v, i) => (v - precedente[i]) & 0xff))
        : riga;
    righe.push(Buffer.concat([Buffer.from([filtro]), dati]));
    precedente = riga;
  }
  const parti = [
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blocco("IHDR", ihdr),
  ];
  if (o.testo)
    parti.push(blocco("tEXt", Buffer.from(`Comment\0${o.testo}`, "latin1")));
  parti.push(
    blocco(
      "IDAT",
      deflateSync(Buffer.concat(righe), { level: o.livello ?? 6 }),
    ),
    blocco("IEND", Buffer.alloc(0)),
  );
  return Buffer.concat(parti);
}

/** Диагонал — „подписът“; `dx`, `dy` го местят по платното. */
const diagonale =
  (dx = 0, dy = 0) =>
  (x: number, y: number) =>
    x - dx >= 10 && x - dx < 90 && Math.abs(x - dx - (y - dy) * 2) <= 1;
const cerchio = (x: number, y: number) =>
  Math.abs(Math.hypot(x - 60, y - 25) - 18) < 1.2;

const hash = (b: Buffer) => {
  const r = leggiFirmaPng(b);
  assert.ok(r.ok, r.ok ? "" : r.errore);
  return r.hash;
};

describe("lo stesso disegno è la stessa firma", () => {
  test("ricompresso, con metadati aggiunti, con un altro filtro: stesso hash", () => {
    const base = hash(png(120, 50, diagonale()));
    assert.match(base, /^[0-9a-f]{64}$/);
    assert.equal(hash(png(120, 50, diagonale(), { livello: 1 })), base);
    assert.equal(
      hash(png(120, 50, diagonale(), { livello: 9, testo: "copia" })),
      base,
    );
    assert.equal(hash(png(120, 50, diagonale(), { filtro: 2 })), base);
  });

  test("spostato sulla tela o su una tela più grande: stesso hash (si ritaglia il disegnato)", () => {
    const base = hash(png(120, 50, diagonale()));
    assert.equal(hash(png(120, 50, diagonale(7, 3))), base);
    assert.equal(hash(png(300, 120, diagonale(40, 20))), base);
  });

  test("tela bianca senza trasparenza o in scala di grigi: stesso disegno, stesso hash", () => {
    const base = hash(png(120, 50, diagonale()));
    for (const tipoColore of [0, 2, 4] as const)
      assert.equal(
        hash(png(120, 50, diagonale(), { tipoColore })),
        base,
        `tipo ${tipoColore}`,
      );
  });

  test("un altro disegno è un'altra firma", () => {
    assert.notEqual(
      hash(png(120, 50, cerchio)),
      hash(png(120, 50, diagonale())),
    );
  });
});

describe("cosa non è una firma della tela", () => {
  test("tela vuota: firma assente", () => {
    const r = leggiFirmaPng(png(120, 50, () => false));
    assert.equal(r.ok, false);
    assert.match(r.ok ? "" : r.errore, /assente/i);
  });

  test("dimensioni oltre il limite, anche solo dichiarate: rifiutate prima di decomprimere", () => {
    assert.equal(
      leggiFirmaPng(png(MAX_LARGHEZZA + 1, 4, diagonale())).ok,
      false,
    );
    assert.equal(leggiFirmaPng(png(4, MAX_ALTEZZA + 1, diagonale())).ok, false);
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { dichiara: [100_000, 100_000] }))
        .ok,
      false,
    );
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { dichiara: [0, 50] })).ok,
      false,
    );
  });

  test("16 bit, interlacciato, dati che non tornano con le dimensioni, non PNG: rifiutati", () => {
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { profondita: 16 })).ok,
      false,
    );
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { interlace: 1 })).ok,
      false,
    );
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { dichiara: [120, 60] })).ok,
      false,
    );
    const rotto = png(120, 50, diagonale());
    assert.equal(leggiFirmaPng(rotto.subarray(0, rotto.length - 30)).ok, false);
    assert.equal(leggiFirmaPng(Buffer.from("GIF89a non è un png")).ok, false);
    assert.equal(leggiFirmaPng(Buffer.alloc(0)).ok, false);
  });

  test("filtro di riga sconosciuto: rifiutato", () => {
    assert.equal(
      leggiFirmaPng(png(120, 50, diagonale(), { filtro: 7 })).ok,
      false,
    );
  });
});
