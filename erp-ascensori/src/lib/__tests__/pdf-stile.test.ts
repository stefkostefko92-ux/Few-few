// PDF-ите в облика на Rilievi (docs/spec/pdf-stile-rilievi.md): текстът и шрифтовете на готовия файл.
//
// Четат се с poppler-utils (`pdftotext`, `pdffonts`) — същото, което вижда човекът, не вътрешността на
// генератора. Без тях тестът пада с подсказка, не се прескача: прескочената проверка на фискален документ
// е зелена отметка без проверка.
import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import {
  MARGINI,
  MODELLO_PREDEFINITO,
  leggiModello,
  type TipoDocumento,
} from "@/lib/pdf/modello";
import { generaPdf, type DocumentoPdf } from "@/lib/pdf/documento";
import { generaLibretto } from "@/lib/pdf/libretto-pdf";
import { documentoEsempio, librettoEsempio } from "@/lib/pdf/esempio";

const DIR = mkdtempSync(join(tmpdir(), "erp-pdf-stile-"));
after(() => rmSync(DIR, { recursive: true, force: true }));

let n = 0;
function file(b: Buffer): string {
  const f = join(DIR, `${++n}.pdf`);
  writeFileSync(f, b);
  return f;
}

function poppler(cmd: string, args: string[]): string {
  try {
    return execFileSync(cmd, args, { encoding: "utf8" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(`${cmd} manca: installa poppler-utils`);
    throw e;
  }
}

/** Текстът на страниците (от–до), с един интервал между думите. */
function testo(b: Buffer, pagine?: [number, number]): string {
  const args = pagine ? ["-f", String(pagine[0]), "-l", String(pagine[1])] : [];
  return poppler("pdftotext", ["-raw", ...args, file(b), "-"])
    .replace(/\s+/g, " ")
    .trim();
}

/** Имената на шрифтовете и дали са вградени. */
function caratteri(b: Buffer): { nome: string; incorporato: boolean }[] {
  return poppler("pdffonts", [file(b)])
    .split("\n")
    .slice(2)
    .filter(Boolean)
    .map((r) => {
      const c = r.trim().split(/\s+/);
      // name type encoding emb sub uni object ID — „emb“ е седмата колона отзад
      return {
        nome: c[0].replace(/^[A-Z]{6}\+/, ""),
        incorporato: c[c.length - 5] === "yes",
      };
    });
}

const pagine = (b: Buffer) =>
  Number(/Pages:\s+(\d+)/.exec(poppler("pdfinfo", [file(b)]))?.[1]);

const AZIENDA = {
  ragioneSociale: "Ascensori Prova S.r.l.",
  partitaIva: "12345678903",
  codiceFiscale: "12345678903",
  indirizzo: "Via dell'Industria 7",
  cap: "20090",
  citta: "Segrate",
  provincia: "MI",
  telefono: "+39 02 1234567",
  email: "info@prova.it",
  pec: "prova@pec.it",
  sitoWeb: "www.prova.it",
  iban: "IT60X0542811101000000123456",
  rea: "MI-1234567",
  capitaleSociale: "50.000,00 €",
  notePiePagina: "Pagamento a 30 giorni.",
};

const GENERATO = new Date(Date.UTC(2026, 11, 2, 9, 5));

const esempio = (
  tipo: Exclude<TipoDocumento, "libretto">,
  extra: Partial<DocumentoPdf> = {},
): DocumentoPdf => ({
  ...documentoEsempio(tipo, AZIENDA, MODELLO_PREDEFINITO),
  generatoIl: GENERATO,
  ...extra,
});

describe("il carattere e il modello come Rilievi", () => {
  test("di base: DejaVu Sans incorporato, nero, margini di 32 pt", async () => {
    assert.equal(MODELLO_PREDEFINITO.carattere, "DejaVu");
    assert.equal(MODELLO_PREDEFINITO.colore, "#000000");
    assert.equal(MARGINI[MODELLO_PREDEFINITO.margine], 32);
    const f = caratteri(await generaPdf(esempio("preventivo")));
    assert.deepEqual([...new Set(f.map((c) => c.nome))].sort(), [
      "DejaVuSans",
      "DejaVuSans-Bold",
    ]);
    assert.ok(
      f.every((c) => c.incorporato),
      "incorporati nel file",
    );
  });

  test("senza i file del carattere esce con Helvetica, non cade", async () => {
    const prima = process.env.PDF_FONT_DIR;
    process.env.PDF_FONT_DIR = join(DIR, "nessun-carattere");
    try {
      const b = await generaPdf(esempio("fattura"));
      const nomi = caratteri(b).map((c) => c.nome);
      assert.ok(nomi.includes("Helvetica"), nomi.join());
      assert.ok(!nomi.some((x) => x.startsWith("DejaVu")));
      assert.match(testo(b), /Documento contabile n\. ESEMPIO-001/);
    } finally {
      if (prima === undefined) delete process.env.PDF_FONT_DIR;
      else process.env.PDF_FONT_DIR = prima;
    }
  });

  test("la scelta del modello resta: Times arriva al file", async () => {
    const b = await generaPdf(
      esempio("ddt", {
        modello: leggiModello({ ...MODELLO_PREDEFINITO, carattere: "Times" }),
      }),
    );
    const nomi = caratteri(b).map((c) => c.nome);
    assert.ok(nomi.includes("Times-Roman") && nomi.includes("Times-Bold"));
  });
});

describe("ogni documento porta i requisiti e il layout di Rilievi", () => {
  const COMUNI = [
    "Ascensori Prova S.r.l.",
    "Via dell'Industria 7, 20090 Segrate (MI)",
    "P. IVA 12345678903",
    "REA MI-1234567",
    "Cap. soc. 50.000,00 €",
    "Pagamento a 30 giorni.",
    "del 15/09/2026",
    "Generato con ERP Ascensori (Carbon Stealth VCC) il 02/12/2026, 10:05",
    "Pagina 1 di 1",
  ];
  const CASI: [Exclude<TipoDocumento, "libretto">, string, string[]][] = [
    [
      "preventivo",
      "Preventivo n. ESEMPIO-001",
      [
        "Spett.le",
        "Condominio Via Roma 12 (esempio)",
        "Oggetto: Adeguamento dell'impianto (esempio)",
        "Validità: 30 giorni",
        "Descrizione",
        "Quantità",
        "Prezzo unit.",
        "Importo",
        "IVA %",
        "Imponibile IVA 22%",
        "IVA 22%",
        "Totale imponibile",
        "Totale IVA",
        "€ 634,40",
      ],
    ],
    [
      "fattura",
      "Documento contabile n. ESEMPIO-001",
      [
        "Spett.le",
        "C.F. 97000000000",
        "Scadenza: 2026-10-15",
        "Imponibile IVA 22%",
        "€ 634,40",
        "IBAN IT60X0542811101000000123456",
        "NON costituisce fattura elettronica",
      ],
    ],
    [
      "ddt",
      "Documento di trasporto n. ESEMPIO-001",
      [
        "Destinatario",
        "Causale del trasporto: Riparazione",
        "U.M.",
        "Peso (kg)",
        "Fune di trazione 10 mm",
        "art. 1, comma 3, D.P.R. 472/1996",
      ],
    ],
    [
      "rapportino",
      "Rapportino di intervento n. ESEMPIO-001",
      [
        "Oggetto: Porta di piano che non si chiude (esempio)",
        "Tecnico: Mario Rossi",
        "Descrizione",
        "Regolato il contatto della porta al piano 3",
        "non costituisce accettazione",
      ],
    ],
    [
      "ordineFornitore",
      "Ordine a fornitore n. ESEMPIO-001",
      [
        "Spett.le",
        "Ricambi Ascensori S.r.l. (esempio)",
        "P. IVA 01234567890",
        "Consegna prevista: 30/09/2026",
        "0,045 €",
        "€ 321,00",
      ],
    ],
  ];

  for (const [tipo, titolo, propri] of CASI)
    test(tipo, async () => {
      const t = testo(await generaPdf(esempio(tipo)));
      for (const atteso of [titolo, ...COMUNI, ...propri])
        assert.ok(t.includes(atteso), `${tipo}: manca «${atteso}»\n${t}`);
    });

  test("l'IBAN solo dove il modello lo vuole; il DDT non ha prezzi", async () => {
    const t = testo(await generaPdf(esempio("ddt")));
    assert.ok(!t.includes("IBAN"));
    assert.ok(!t.includes("Prezzo unit."));
    assert.ok(!t.includes("Totale imponibile"));
  });

  test("il cliente del rapportino si chiama Cliente", async () => {
    const t = testo(
      await generaPdf(
        esempio("rapportino", {
          destinatario: { denominazione: "Condominio Aurora" },
        }),
      ),
    );
    assert.match(t, /Cliente Condominio Aurora/);
  });
});

describe("i blocchi", () => {
  test("note, ritenuta e netto a pagare", async () => {
    const t = testo(
      await generaPdf(
        esempio("fattura", {
          note: "Bonifico entro fine mese.",
          ritenuta: { aliquota: "4", importo: "20.80", netto: "613.60" },
        }),
      ),
    );
    assert.match(t, /Note Bonifico entro fine mese\./);
    assert.match(t, /Ritenuta d'acconto 4% − 20,80 €/);
    assert.match(t, /Netto a pagare € 613,60/);
  });

  test("scissione dei pagamenti", async () => {
    const t = testo(
      await generaPdf(esempio("fattura", { splitPayment: true })),
    );
    assert.match(t, /IVA \(scissione dei pagamenti\)/);
    assert.match(t, /Netto a pagare € 520,00/);
  });

  test("per accettazione e per ricevuta della merce", async () => {
    const conFirma = leggiModello({
      ...MODELLO_PREDEFINITO,
      documenti: {
        ...MODELLO_PREDEFINITO.documenti,
        preventivo: {
          ...MODELLO_PREDEFINITO.documenti.preventivo,
          firmaAccettazione: true,
        },
        ddt: { ...MODELLO_PREDEFINITO.documenti.ddt, firmaAccettazione: true },
      },
    });
    const p = testo(
      await generaPdf(esempio("preventivo", { modello: conFirma })),
    );
    assert.match(p, /Per accettazione Data Timbro e firma del cliente/);
    const d = testo(await generaPdf(esempio("ddt", { modello: conFirma })));
    assert.match(d, /Per ricevuta della merce Data Firma del destinatario/);
  });

  test("il rapportino firmato: nome, ruolo e data sotto la firma", async () => {
    const t = testo(
      await generaPdf(
        esempio("rapportino", {
          avvertenza: null,
          firma: {
            immagine: "data:image/png;base64,AAAA",
            nome: "Anna Bianchi",
            ruolo: "Amministratrice",
            data: new Date(Date.UTC(2026, 8, 15, 10)),
          },
        }),
      ),
    );
    assert.match(t, /Firma del cliente: Anna Bianchi/);
    assert.match(t, /\(firma non disponibile\)/);
    assert.match(t, /Amministratrice · firmato il 15\/09\/2026/);
  });

  test("il rapportino confermato: le due firme affiancate con i nomi e il sigillo sotto", async () => {
    const t = testo(
      await generaPdf(
        esempio("rapportino", {
          avvertenza: null,
          firma: {
            immagine: "data:image/png;base64,AAAA",
            nome: "Anna Bianchi",
            ruolo: "Amministratrice",
            data: new Date(Date.UTC(2026, 8, 15, 10)),
            tecnico: {
              immagine: "data:image/png;base64,AAAA",
              nome: "Luca Verdi",
            },
            sigillo:
              "Firmato e confermato il 15/09/2026 12:00 · impronta 0123456789abcdef",
          },
        }),
      ),
    );
    assert.match(t, /Il tecnico: Luca Verdi/);
    assert.match(t, /Per il cliente: Anna Bianchi/);
    assert.match(
      t,
      /Firmato e confermato il 15\/09\/2026 12:00 · impronta 0123456789abcdef/,
    );
  });

  test("testi del modello e campi: compilati prima e dopo la tabella", async () => {
    const m = leggiModello({
      ...MODELLO_PREDEFINITO,
      documenti: {
        ...MODELLO_PREDEFINITO.documenti,
        preventivo: {
          ...MODELLO_PREDEFINITO.documenti.preventivo,
          testoIniziale: "Gentile {destinatario}, come da accordi.",
          testoFinale: "Totale {totale}. Distinti saluti, {azienda}.",
          notaPiede: "Documento {numero} del {data}",
        },
      },
    });
    const t = testo(await generaPdf(esempio("preventivo", { modello: m })));
    assert.match(
      t,
      /Gentile Condominio Via Roma 12 \(esempio\), come da accordi\./,
    );
    assert.match(
      t,
      /Totale 634,40 €\. Distinti saluti, Ascensori Prova S\.r\.l\./,
    );
    assert.match(t, /Documento ESEMPIO-001 del 15\/09\/2026/);
  });

  test("80 righe: più pagine, l'intestazione della tabella su ognuna, mai una pagina vuota", async () => {
    const righe = Array.from({ length: 80 }, (_, i) => ({
      descrizione: `Riga ${i + 1} con una descrizione abbastanza lunga da andare a capo nella colonna`,
      quantita: "1",
      prezzoUnitario: "10.00",
      aliquotaIva: "22",
      totale: "10.00",
    }));
    const b = await generaPdf(esempio("fattura", { righe }));
    const tot = pagine(b);
    assert.ok(tot > 1);
    for (let p = 1; p <= tot; p++) {
      const t = testo(b, [p, p]);
      assert.match(t, new RegExp(`Pagina ${p} di ${tot}`));
      assert.ok(t.length > 120, `pagina ${p} quasi vuota: ${t}`);
      if (/Riga \d+ con/.test(t)) assert.match(t, /Descrizione/);
    }
    assert.match(testo(b, [tot, tot]), /REA MI-1234567/);
    const senza = await generaPdf(
      esempio("fattura", {
        righe,
        modello: { ...MODELLO_PREDEFINITO, numeriPagina: false },
      }),
    );
    assert.equal(pagine(senza), tot);
    assert.ok(!testo(senza).includes("Pagina 1 di"));
  });
});

describe("il libretto", () => {
  test("intestazione, titolo a destra, sezioni e piede come Rilievi", async () => {
    const b = await generaLibretto({
      ...librettoEsempio(AZIENDA, MODELLO_PREDEFINITO),
      generatoIl: GENERATO,
      problemi: ["Manca la matricola comunale."],
    });
    const t = testo(b);
    for (const atteso of [
      "Ascensori Prova S.r.l.",
      "P. IVA 12345678903",
      "Libretto dell'impianto",
      "Matricola MI-000000",
      "Non sostituisce i verbali originali",
      "Dati mancanti",
      "Manca la matricola comunale.",
      "IDENTIFICAZIONE",
      "Matricola Comune MI-000000",
      "DATI TECNICI",
      "Portata 480 kg",
      "VERIFICHE PERIODICHE",
      "verbale V-0001",
      "INTERVENTI DI MANUTENZIONE",
      "RAP-ESEMPIO",
      "Generato con ERP Ascensori (Carbon Stealth VCC) il 02/12/2026, 10:05",
      "Pagina 1 di 1",
    ])
      assert.ok(t.includes(atteso), `manca «${atteso}»\n${t}`);
    assert.deepEqual([...new Set(caratteri(b).map((c) => c.nome))].sort(), [
      "DejaVuSans",
      "DejaVuSans-Bold",
    ]);
  });

  test("senza verifiche né interventi lo dice; con molti interventi va a capo", async () => {
    const base = librettoEsempio(AZIENDA, MODELLO_PREDEFINITO);
    const vuoto = testo(
      await generaLibretto({ ...base, verifiche: [], interventi: [] }),
    );
    assert.match(vuoto, /Nessuna verifica registrata\./);
    assert.match(vuoto, /Nessun intervento registrato\./);
    const molti = await generaLibretto({
      ...base,
      interventi: Array.from({ length: 60 }, (_, i) => ({
        ...base.interventi[0],
        numero: `RAP-${i}`,
        controlli: { vFuni: i % 2 === 0, vParacadute: false },
        firmatoAt: i % 3 ? base.interventi[0].firmatoAt : null,
      })),
    });
    const tot = pagine(molti);
    assert.ok(tot > 1);
    assert.match(
      testo(molti, [tot, tot]),
      new RegExp(`Pagina ${tot} di ${tot}`),
    );
  });
});

// ── Крайните случаи: дълго, повредено, празно — документът излиза винаги ──

/** PNG 2×2 RGB, без компресия на редовете (истински, pdfkit го чете). */
function png(): Buffer {
  const crcT: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcT.push(c >>> 0);
  }
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const blocco = (tipo: string, dati: Buffer) => {
    const t = Buffer.from(tipo, "latin1");
    const l = Buffer.alloc(4);
    l.writeUInt32BE(dati.length);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(Buffer.concat([t, dati])));
    return Buffer.concat([l, t, dati, c]);
  };
  const ihdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const riga = Buffer.from([0, 9, 9, 9, 9, 9, 9]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    blocco("IHDR", ihdr),
    blocco("IDAT", deflateSync(Buffer.concat([riga, riga]))),
    blocco("IEND", Buffer.alloc(0)),
  ]);
}

describe("i casi limite", () => {
  const LUNGO = "Parola ".repeat(400).trim();

  test("testi lunghi: accorciati con «…» dove serve una riga, mai fuori dal foglio", async () => {
    const b = await generaPdf(
      esempio("preventivo", {
        numero: "N".repeat(120),
        destinatario: {
          denominazione: `Condominio ${"Grande ".repeat(30)}`,
          indirizzo: "Via Lunga 1",
          partitaIva: "01234567890",
          codiceFiscale: "97000000000",
        },
        oggetto: LUNGO,
        righe: [
          {
            descrizione: LUNGO.repeat(3),
            quantita: "",
            prezzoUnitario: null,
            aliquotaIva: null,
            totale: null,
          },
        ],
        riepilogo: [{ aliquota: "10.5", imponibile: "1.00", imposta: "0.11" }],
        totaleLordo: null,
        note: LUNGO.repeat(6),
      }),
    );
    const t = testo(b);
    assert.match(t, /…/);
    assert.match(t, /Imponibile IVA 10,5%/);
    assert.match(t, /Totale € —/);
    assert.match(t, /Note Parola Parola/);
    assert.ok(pagine(b) >= 2);
  });

  test("righe senza prezzo né peso, nessuna riga", async () => {
    const t = testo(
      await generaPdf(
        esempio("ddt", {
          righe: [{ descrizione: "Senza peso", quantita: "abc", um: null }],
        }),
      ),
    );
    assert.match(t, /Senza peso abc —/);
    const vuoto = testo(await generaPdf(esempio("ddt", { righe: [] })));
    assert.match(vuoto, /Nessuna riga/);
  });

  test("con il logo: il nome passa a destra sopra i dati; logo rotto o assente — solo il nome", async () => {
    const azienda = { ...AZIENDA, logo: png() };
    for (const logo of [
      png(),
      Buffer.concat([png().subarray(0, 40), Buffer.from("x")]),
    ]) {
      const b = await generaPdf(
        esempio("fattura", { azienda: { ...azienda, logo } }),
      );
      assert.match(testo(b), /Ascensori Prova S\.r\.l\./);
    }
    const senzaLogo = await generaPdf(
      esempio("fattura", {
        azienda,
        modello: leggiModello({
          ...MODELLO_PREDEFINITO,
          logo: { posizione: "nessuna", larghezza: 100 },
        }),
      }),
    );
    assert.match(testo(senzaLogo), /Ascensori Prova S\.r\.l\./);
  });

  test("il libretto completo: logo, testi del modello, verifiche negative, interventi senza controlli", async () => {
    const base = librettoEsempio(AZIENDA, MODELLO_PREDEFINITO);
    const modello = leggiModello({
      ...MODELLO_PREDEFINITO,
      documenti: {
        ...MODELLO_PREDEFINITO.documenti,
        libretto: {
          ...MODELLO_PREDEFINITO.documenti.libretto,
          testoIniziale: "Libretto di {azienda}.",
          testoFinale: "Fine del libretto {numero}.",
          notaPiede: "Aggiornato al {data}.",
        },
      },
    });
    for (const logo of [
      png(),
      Buffer.concat([png().subarray(0, 40), Buffer.from("x")]),
      Buffer.from("non è un'immagine"),
      null,
    ]) {
      const b = await generaLibretto({
        ...base,
        modello,
        generatoIl: GENERATO,
        azienda: { ...AZIENDA, logo },
        impianto: {
          ...base.impianto,
          matricolaComune: null,
          comune: null,
          dataComunicazione: null,
          anno: null,
          portata: null,
          persone: null,
          velocita: null,
          fermate: null,
          indirizzo: null,
          piano: null,
          organismoNotificato: null,
          tipo: "SCONOSCIUTO",
          regime: "ALTRO",
          condominio: null,
          amministratore: null,
        },
        verifiche: [
          {
            ...base.verifiche[0],
            esito: "NEGATIVO",
            tipo: "STRAORDINARIA",
            organismo: null,
            numeroVerbale: null,
            prescrizioni: "Sostituire la fune.",
          },
          { ...base.verifiche[0], esito: "STRANO" },
        ],
        interventi: [
          {
            ...base.interventi[0],
            tipoIntervento: "SCONOSCIUTO",
            tecnico: null,
            firmatoAt: null,
            controlli: { vFuni: true, vParacadute: false },
          },
        ],
      });
      const t = testo(b);
      for (const atteso of [
        "Matricola ESEMPIO-001",
        "Libretto di Ascensori Prova S.r.l.",
        "Fine del libretto ESEMPIO-001.",
        "Aggiornato al 02/12/2026.",
        "Negativo",
        "Straordinaria — organismo non indicato",
        "Prescrizioni: Sostituire la fune.",
        "STRANO",
        "Integrità delle funi o catene: conforme",
        "Prova del paracadute: NON CONFORME",
        "Tecnico: — · non firmato",
      ])
        assert.ok(t.includes(atteso), `manca «${atteso}»\n${t}`);
    }
  });
});
