// „Importa dati“ — docs/spec/importazione.md, критерий 1.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import { leggiCsv, leggiCsvNumerato } from "../import/csv";
import { leggiXlsx, LIMITI_XLSX } from "../import/xlsx";
import {
  MODELLI_IMPORT,
  ENTITA_IMPORTABILI,
  MASSIMO_RIGHE_IMPORT,
  DIMENSIONE_MASSIMA_IMPORT,
  normalizzaIntestazione,
  mappaColonne,
  convertiValore,
  rigaDaCelle,
  chiaviNaturali,
  csvModello,
} from "../importazione";
import { creaZip } from "../zip";

describe("CSV", () => {
  test("`;` или `,` — разпознава се; кавички, удвоена кавичка, нов ред в кавички, BOM", () => {
    assert.deepEqual(leggiCsv('﻿a;b\r\n1;"x;y"\r\n'), [
      ["a", "b"],
      ["1", "x;y"],
    ]);
    assert.deepEqual(leggiCsv('a,b\n"di ""Mario""","riga\nnuova"\n'), [
      ["a", "b"],
      ['di "Mario"', "riga\nnuova"],
    ]);
  });
  test("празни редове отпадат; липсваща последна клетка — празна", () => {
    assert.deepEqual(leggiCsv("a;b;c\n\n1;2\n"), [
      ["a", "b", "c"],
      ["1", "2"],
    ]);
  });
  test("незатворена кавичка — до края, без да виси (линейно)", () => {
    const t0 = performance.now();
    const r = leggiCsv('a\n"' + "x".repeat(500_000));
    assert.equal(r.length, 2);
    assert.ok(performance.now() - t0 < 500);
  });
});

/**
 * ZIP с deflate — какъвто прави Excel (нашият `creaZip` е само „stored“).
 * `dichiarata` — лъжлив размер в директорията; `rotto` — повреден поток.
 */
function zipDeflate(
  voci: { nome: string; testo: string; dichiarata?: number; rotto?: boolean }[],
): Uint8Array {
  const parti: Buffer[] = [];
  const centrale: Buffer[] = [];
  let off = 0;
  for (const v of voci) {
    const dati = Buffer.from(v.testo);
    // 0xff… — блок от тип 3 (запазен): невалиден deflate.
    const compr = v.rotto ? Buffer.alloc(8, 0xff) : deflateRawSync(dati);
    const nome = Buffer.from(v.nome);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(8, 8);
    h.writeUInt32LE(crc32(dati), 14);
    h.writeUInt32LE(compr.length, 18);
    h.writeUInt32LE(dati.length, 22);
    h.writeUInt16LE(nome.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc32(dati), 16);
    c.writeUInt32LE(compr.length, 20);
    c.writeUInt32LE(v.dichiarata ?? dati.length, 24);
    c.writeUInt16LE(nome.length, 28);
    c.writeUInt32LE(off, 42);
    parti.push(h, nome, compr);
    centrale.push(c, nome);
    off += 30 + nome.length + compr.length;
  }
  const cd = Buffer.concat(centrale);
  const fine = Buffer.alloc(22);
  fine.writeUInt32LE(0x06054b50, 0);
  fine.writeUInt16LE(voci.length, 8);
  fine.writeUInt16LE(voci.length, 10);
  fine.writeUInt32LE(cd.length, 12);
  fine.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parti, cd, fine]));
}

const WORKBOOK = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Impianti" sheetId="1" r:id="rId1"/></sheets></workbook>`;
const RELS = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
const SHARED = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3"><si><t>Matricola</t></si><si><t>Marca</t></si><si><r><t>Sch</t></r><r><t>indler &amp; C.</t></r></si></sst>`;
const FOGLIO = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Anno</t></is></c></row>
<row r="2"><c r="A2"><v>12345</v></c><c r="C2"><v>1998</v></c><c r="B2" t="s"><v>2</v></c></row>
<row r="4"><c r="B4" t="str"><v>KONE</v></c></row>
</sheetData></worksheet>`;

describe("XLSX", () => {
  const voci = [
    { nome: "xl/workbook.xml", testo: WORKBOOK },
    { nome: "xl/_rels/workbook.xml.rels", testo: RELS },
    { nome: "xl/sharedStrings.xml", testo: SHARED },
    { nome: "xl/worksheets/sheet1.xml", testo: FOGLIO },
  ];
  const atteso = [
    ["Matricola", "Marca", "Anno"],
    ["12345", "Schindler & C.", "1998"],
    ["", "KONE", ""],
  ];
  test("първият лист: споделени низове (и на части), числа, вграден низ, празни клетки, ред без първа колона", () => {
    assert.deepEqual(leggiXlsx(zipDeflate(voci)), {
      ok: true,
      righe: atteso,
      numeri: [1, 2, 4],
    });
  });
  test("и без компресия („stored“)", () => {
    const zip = creaZip(
      voci.map((v) => ({
        nome: v.nome,
        dati: new TextEncoder().encode(v.testo),
      })),
      new Date("2026-12-01T10:00:00Z"),
    );
    assert.deepEqual(leggiXlsx(zip), {
      ok: true,
      righe: atteso,
      numeri: [1, 2, 4],
    });
  });
  test("числовите ентитети в клетка; непознатите остават, нулата отпада", () => {
    const foglio = `<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>&#65;&#x42;&#0;&amp;&foo;</v></c></row></sheetData></worksheet>`;
    const r = leggiXlsx(
      zipDeflate([
        ...voci.slice(0, 2),
        { nome: "xl/worksheets/sheet1.xml", testo: foglio },
      ]),
    );
    assert.deepEqual(r, { ok: true, righe: [["AB&&foo;"]], numeri: [1] });
  });
  test("не е ZIP, без лист, с DTD — отказ с причина", () => {
    assert.equal(leggiXlsx(new TextEncoder().encode("a;b")).ok, false);
    const r = leggiXlsx(
      zipDeflate([{ nome: "xl/workbook.xml", testo: WORKBOOK }]),
    );
    assert.deepEqual(r, { ok: false, motivo: "Foglio di lavoro non trovato" });
    const dtd = leggiXlsx(
      zipDeflate([
        ...voci.slice(0, 3),
        {
          nome: "xl/worksheets/sheet1.xml",
          testo: `<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${FOGLIO}`,
        },
      ]),
    );
    assert.deepEqual(dtd, { ok: false, motivo: "File con DTD non accettato" });
  });
  test("бомба и твърде много записи — отказ, без да се разархивира", () => {
    assert.ok(LIMITI_XLSX.voci >= 50 && LIMITI_XLSX.decompressi > 0);
    const bomba = zipDeflate([
      ...voci.slice(0, 3),
      {
        nome: "xl/worksheets/sheet1.xml",
        testo: "<a>" + " ".repeat(LIMITI_XLSX.decompressi + 10) + "</a>",
      },
    ]);
    assert.deepEqual(leggiXlsx(bomba), {
      ok: false,
      motivo: "File Excel troppo grande una volta decompresso",
    });
    // Директорията обявява 10 байта, потокът дава повече от тавана: спира се
    // ПО ВРЕМЕ на разархивирането, не след него.
    const bugiardo = zipDeflate([
      ...voci.slice(0, 3),
      {
        nome: "xl/worksheets/sheet1.xml",
        testo: "<a>" + " ".repeat(LIMITI_XLSX.decompressi + 10) + "</a>",
        dichiarata: 10,
      },
    ]);
    assert.deepEqual(leggiXlsx(bugiardo), {
      ok: false,
      motivo: "File Excel troppo grande una volta decompresso",
    });
    const rotto = zipDeflate([
      ...voci.slice(0, 3),
      { nome: "xl/worksheets/sheet1.xml", testo: FOGLIO, rotto: true },
    ]);
    assert.deepEqual(leggiXlsx(rotto), {
      ok: false,
      motivo: "Il file non è un file Excel (.xlsx) valido",
    });
    const tanti = zipDeflate(
      Array.from({ length: LIMITI_XLSX.voci + 1 }, (_, i) => ({
        nome: `x${i}.xml`,
        testo: "<a/>",
      })),
    );
    assert.deepEqual(leggiXlsx(tanti), {
      ok: false,
      motivo: "File Excel non valido (troppi elementi)",
    });
  });
});

describe("колоните", () => {
  test("заглавията — без регистър, ударения и знаци; псевдоними", () => {
    assert.equal(normalizzaIntestazione("  P.IVA "), "piva");
    assert.equal(normalizzaIntestazione("Città"), "citta");
    const m = mappaColonne(
      ["Ragione sociale", "Partita IVA", "Colonna strana", "e-mail"],
      MODELLI_IMPORT.fornitori,
    );
    assert.deepEqual(m.indici, { ragioneSociale: 0, partitaIva: 1, email: 3 });
    assert.deepEqual(m.ignorate, ["Colonna strana"]);
    assert.deepEqual(m.mancanti, []);
    assert.deepEqual(
      mappaColonne(["Note"], MODELLI_IMPORT.fornitori).mancanti,
      ["Ragione sociale"],
    );
  });
  test("всеки вид има ключ, шаблон и само познати полета", () => {
    assert.deepEqual([...ENTITA_IMPORTABILI].sort(), [
      "amministratori",
      "articoli_magazzino",
      "condomini",
      "dipendenti",
      "fornitori",
      "impianti",
    ]);
    assert.equal(MASSIMO_RIGHE_IMPORT, 2000);
    assert.equal(DIMENSIONE_MASSIMA_IMPORT, 2_000_000);
    for (const e of ENTITA_IMPORTABILI) {
      const csv = csvModello(e);
      assert.ok(csv.startsWith("﻿"), e);
      const [intest, esempio] = csv.slice(1).trim().split("\r\n");
      const n = MODELLI_IMPORT[e].colonne.length;
      assert.equal(intest.split(";").length, n, e);
      assert.equal(esempio.split(";").length, n, e);
    }
  });
});

describe("стойностите", () => {
  test("цели числа, дробни, дати (вкл. серийно число на Excel), да/не, изброими", () => {
    assert.deepEqual(convertiValore({ tipo: "intero" }, "1.200"), {
      valore: 1200,
    });
    assert.deepEqual(convertiValore({ tipo: "intero" }, "1 200"), {
      valore: 1200,
    });
    assert.deepEqual(convertiValore({ tipo: "intero" }, "12,5"), {
      errore: "numero intero non valido",
    });
    assert.deepEqual(convertiValore({ tipo: "decimale" }, "4,20"), {
      valore: "4.20",
    });
    assert.deepEqual(convertiValore({ tipo: "decimale" }, "1.234,56"), {
      valore: "1234.56",
    });
    assert.deepEqual(convertiValore({ tipo: "decimale" }, "4,2,0"), {
      errore: "numero non valido",
    });
    assert.deepEqual(convertiValore({ tipo: "data" }, "31/01/2027"), {
      valore: "2027-01-31",
    });
    assert.deepEqual(convertiValore({ tipo: "data" }, "2027-01-31"), {
      valore: "2027-01-31",
    });
    assert.deepEqual(convertiValore({ tipo: "data" }, "46418"), {
      valore: "2027-01-31",
    });
    assert.deepEqual(convertiValore({ tipo: "data" }, "31/02/2027"), {
      errore: "data non valida",
    });
    assert.deepEqual(convertiValore({ tipo: "booleano" }, "Sì"), {
      valore: true,
    });
    assert.deepEqual(convertiValore({ tipo: "booleano" }, "no"), {
      valore: false,
    });
    assert.deepEqual(convertiValore({ tipo: "booleano" }, "forse"), {
      errore: "valore sì/no non valido",
    });
    const tipo = {
      tipo: "enum" as const,
      valori: { ELETTRICO: "Elettrico", IDRAULICO: "Oleodinamico" },
    };
    assert.deepEqual(convertiValore(tipo, "oleodinamico"), {
      valore: "IDRAULICO",
    });
    assert.deepEqual(convertiValore(tipo, "elettrico"), {
      valore: "ELETTRICO",
    });
    assert.deepEqual(convertiValore(tipo, "a vapore"), {
      errore: "valore non previsto (Elettrico, Oleodinamico)",
    });
    assert.deepEqual(convertiValore({ tipo: "testo" }, "  "), { valore: null });
    assert.deepEqual(convertiValore({ tipo: "lista" }, "Otis, KONE"), {
      valore: ["Otis", "KONE"],
    });
  });
  test("редът: данни, грешки по колона, връзки по име отделно", () => {
    const m = MODELLI_IMPORT.impianti;
    const mappa = mappaColonne(
      ["Matricola", "Marca", "Modello", "Anno", "Condominio"],
      m,
    );
    const r = rigaDaCelle(m, mappa, [
      "A1",
      "Otis",
      "Gen2",
      "19x8",
      "Cond. Aurora",
    ]);
    assert.deepEqual(r.dati, {
      matricola: "A1",
      marca: "Otis",
      modello: "Gen2",
    });
    assert.deepEqual(r.errori, ["Anno: numero intero non valido"]);
    assert.deepEqual(r.riferimenti, { condominio: "Cond. Aurora" });
  });
  test("естественият ключ — без регистър и интервали; резервният", () => {
    assert.deepEqual(
      chiaviNaturali("fornitori", {
        partitaIva: " 01234567890 ",
      }),
      ["piva:01234567890"],
    );
    assert.deepEqual(
      chiaviNaturali("fornitori", { ragioneSociale: "Ricambi  Nord" }),
      ["nome:ricambi nord"],
    );
    assert.deepEqual(
      chiaviNaturali("articoli_magazzino", { codice: "Fun-D10" }),
      ["codice:fun-d10"],
    );
    assert.deepEqual(chiaviNaturali("articoli_magazzino", {}), []);
    assert.deepEqual(chiaviNaturali("amministratori", { nome: "X" }), []);
    assert.deepEqual(chiaviNaturali("condomini", { nome: "Solo nome" }), []);
    assert.deepEqual(chiaviNaturali("dipendenti", { nome: "G" }), []);
  });
});

describe("всички ключове за сравнение", () => {
  test("съвпадение по който и да е идентификатор", () => {
    assert.deepEqual(
      chiaviNaturali("amministratori", {
        partitaIva: "01234567890",
        codiceFiscale: "BNCMRA80A01F205X",
        email: "A@B.it",
      }),
      ["piva:01234567890", "cf:bncmra80a01f205x", "email:a@b.it"],
    );
    assert.deepEqual(
      chiaviNaturali("condomini", { nome: "Aurora", indirizzo: "Via Verdi 3" }),
      ["nome:aurora|via verdi 3"],
    );
    assert.deepEqual(
      chiaviNaturali("dipendenti", {
        nome: "G",
        cognome: "E",
        codiceFiscale: "X",
      }),
      ["cf:x", "nome:g|e|"],
    );
    assert.deepEqual(
      chiaviNaturali("fornitori", { ragioneSociale: "R", partitaIva: "1" }),
      ["piva:1", "nome:r"],
    );
    assert.deepEqual(chiaviNaturali("impianti", { matricola: "M1" }), [
      "matricola:m1",
    ]);
    assert.deepEqual(chiaviNaturali("impianti", {}), []);
  });
  test("видът на импиант — по етикета от нормативата", () => {
    const tipo = MODELLI_IMPORT.impianti.colonne.find(
      (c) => c.campo === "tipo",
    );
    assert.ok(tipo);
    assert.deepEqual(convertiValore(tipo.tipo, "piattaforma elevatrice"), {
      valore: "PIATTAFORMA_ELEVATRICE",
    });
  });
});

describe("водещите нули, изгубени от Excel", () => {
  test("P. IVA до 11 цифри, CAP до 5; текст и пълна дължина — без промяна", () => {
    const m = MODELLI_IMPORT.fornitori;
    const r = rigaDaCelle(m, mappaColonne(["Ragione sociale", "P.IVA"], m), [
      "X",
      "1234567890",
    ]);
    assert.equal(r.dati.partitaIva, "01234567890");
    const c = MODELLI_IMPORT.condomini;
    const rc = rigaDaCelle(
      c,
      mappaColonne(["Nome", "Indirizzo", "Città", "CAP", "Codice fiscale"], c),
      ["A", "Via B", "Roma", "184", "BNCMRA80A01H501X"],
    );
    assert.equal(rc.dati.cap, "00184");
    assert.equal(rc.dati.codiceFiscale, "BNCMRA80A01H501X");
  });
});

describe("прегледът на C6 — регресии", () => {
  test("XLSX с повече редове от лимита — отказ ПО ВРЕМЕ на разбора (памет)", () => {
    const редове = Array.from(
      { length: MASSIMO_RIGHE_IMPORT + 5 },
      (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`,
    ).join("");
    const t0 = performance.now();
    const r = leggiXlsx(
      zipDeflate([
        { nome: "xl/workbook.xml", testo: WORKBOOK },
        { nome: "xl/_rels/workbook.xml.rels", testo: RELS },
        {
          nome: "xl/worksheets/sheet1.xml",
          testo: `<worksheet><sheetData>${редове}</sheetData></worksheet>`,
        },
      ]),
    );
    assert.deepEqual(r, {
      ok: false,
      motivo: `Troppe righe: massimo ${MASSIMO_RIGHE_IMPORT} per importazione`,
    });
    assert.ok(performance.now() - t0 < 500);
  });
  test("цяло число: „12.5“ е грешка, не 125; „1.200“ и „1.200.000“ — хиляди", () => {
    for (const v of ["12.5", "1.5", "12,5", "1.20"])
      assert.deepEqual(
        convertiValore({ tipo: "intero" }, v),
        { errore: "numero intero non valido" },
        v,
      );
    assert.deepEqual(convertiValore({ tipo: "intero" }, "1.200"), {
      valore: 1200,
    });
    assert.deepEqual(convertiValore({ tipo: "intero" }, "1.200.000"), {
      valore: 1_200_000,
    });
  });
  test("само година в колона за дата е грешка, не 1905", () => {
    for (const v of ["1998", "2027"])
      assert.deepEqual(
        convertiValore({ tipo: "data" }, v),
        { errore: "data non valida" },
        v,
      );
  });
  test("номерът на реда — от файла: празните редове и клетки на няколко реда се броят", () => {
    assert.deepEqual(leggiCsvNumerato('a;b\n\n1;"x\ny"\n\n2;z\n'), {
      righe: [
        ["a", "b"],
        ["1", "x\ny"],
        ["2", "z"],
      ],
      numeri: [1, 3, 6],
    });
  });
});
