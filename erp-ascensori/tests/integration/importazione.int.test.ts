// „Importa dati“ — docs/spec/importazione.md, критерий 2, през реална база.
// Своя фирма: кондоминиумите, импиантите и артикулите са точно изброими.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { BASE, comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { creaZip } from "../../src/lib/zip";

let master: Sessione;
let admin: Sessione;
let responsabile: Sessione;
let estranea: Sessione;
let tenantId: string;

after(() => prisma.$disconnect());

async function creaAzienda(etichetta: string) {
  const slug = unico(etichetta)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-");
  const t = await master.post<{ id: string }>("/api/tenants", {
    slug,
    ragioneSociale: `Azienda ${etichetta}`,
    email: `${slug}@test.local`,
  });
  assert.equal(t.status, 201, JSON.stringify(t.dati));
  const utente = async (ruolo: string) => {
    const email = `${slug}-${ruolo.toLowerCase()}@test.local`;
    const u = await master.post("/api/utenti", {
      email,
      password: PASSWORD,
      nome: ruolo,
      cognome: etichetta,
      ruolo,
      tenantId: t.dati.id,
    });
    assert.equal(u.status, 201, JSON.stringify(u.dati));
    const s = new Sessione();
    assert.equal(await s.entra(email), 200);
    return s;
  };
  return { id: t.dati.id, utente };
}

before(async () => {
  master = await comeRuolo("MASTER");
  const a = await creaAzienda("import");
  tenantId = a.id;
  admin = await a.utente("ADMIN");
  responsabile = await a.utente("RESPONSABILE");
  estranea = await (await creaAzienda("import-altra")).utente("ADMIN");
});

interface Riga {
  n: number;
  stato: "pronta" | "errori" | "presente" | "duplicato";
  dati: Record<string, unknown>;
  extra: Record<string, number>;
  errori: string[];
  motivo?: string;
}
interface Anteprima {
  righe: Riga[];
  ignorate: string[];
  riepilogo: Record<string, number>;
  error?: string;
}

const anteprima = (
  entita: string,
  contenuto: string | Uint8Array,
  nome = "dati.csv",
  s = admin,
) =>
  s.post<Anteprima>("/api/import/anteprima", {
    entita,
    nome,
    contenuto: Buffer.from(contenuto).toString("base64"),
  });

const importa = (entita: string, righe: Riga[], s = admin) =>
  s.post<{
    importate: number;
    errori: { riga: number; errore: string }[];
    saltate: { riga: number; motivo: string }[];
  }>("/api/import", {
    entita,
    righe: righe.map((r) => ({ ...r.dati, ...r.extra })),
  });

describe("прегледът и внасянето", () => {
  test("преглед — нищо не се записва; грешката е по колона; непознатата колона се казва", async () => {
    const tag = unico("Aurora");
    const csv =
      "Nome;Indirizzo;Città;Colonna strana\r\n" +
      `${tag} 1;Via Verdi 3;Milano;x\r\n` +
      `${tag} 2;Via Roma 5;;y\r\n` +
      `${tag} 3;Via Po 1;Torino;z\r\n`;
    const prima = await prisma.condominio.count({ where: { tenantId } });
    const r = await anteprima("condomini", csv);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.deepEqual(
      r.dati.righe.map((x) => [x.n, x.stato]),
      [
        [2, "pronta"],
        [3, "errori"],
        [4, "pronta"],
      ],
    );
    assert.match(r.dati.righe[1].errori.join(), /Città: campo obbligatorio/);
    assert.deepEqual(r.dati.ignorate, ["Colonna strana"]);
    assert.equal(r.dati.riepilogo.pronte, 2);
    assert.equal(await prisma.condominio.count({ where: { tenantId } }), prima);

    const pronte = r.dati.righe.filter((x) => x.stato === "pronta");
    const i = await importa("condomini", pronte);
    assert.equal(i.status, 200, JSON.stringify(i.dati));
    assert.equal(i.dati.importate, 2);

    // Второ внасяне на същото: дубликат в базата, не нов запис.
    const di_nuovo = await anteprima("condomini", csv);
    assert.deepEqual(
      di_nuovo.dati.righe.map((x) => x.stato),
      ["presente", "errori", "presente"],
    );
    const forzato = await importa("condomini", pronte);
    assert.equal(forzato.dati.importate, 0);
    assert.deepEqual(
      forzato.dati.saltate.map((x) => x.motivo),
      ["già presente", "già presente"],
    );
  });

  test("импиант → кондоминиум по име; двусмислено и непознато → грешка; дубликат във файла", async () => {
    const unicoNome = unico("Unico");
    const gemelli = unico("Gemelli");
    for (const [nome, indirizzo] of [
      [unicoNome, "Via A 1"],
      [gemelli, "Via B 1"],
      [gemelli, "Via C 1"],
    ]) {
      const c = await admin.post("/api/condomini", {
        nome,
        indirizzo,
        citta: "Milano",
      });
      assert.equal(c.status, 201, JSON.stringify(c.dati));
    }
    const m = unico("MAT");
    const csv =
      "Matricola;Marca;Modello;Tipo;Anno;Condominio\n" +
      `${m}-1;Otis;Gen2;Ascensore;2019;${unicoNome}\n` +
      `${m}-2;KONE;Mono;Ascensore;2010;${gemelli}\n` +
      `${m}-3;Schindler;3300;Ascensore;2015;Inesistente\n` +
      `${m}-1;Otis;Gen2;Ascensore;2019;${unicoNome}\n`;
    const r = await anteprima("impianti", csv);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const [a, b, c, d] = r.dati.righe;
    assert.equal(a.stato, "pronta");
    assert.ok(a.dati.condominioId, "връзката е решена");
    assert.equal(a.dati.tipo, "ASCENSORE");
    assert.match(b.errori.join(), /Più condomìni/);
    assert.match(c.errori.join(), /non trovato/);
    assert.equal(d.stato, "duplicato");
    assert.match(d.motivo ?? "", /riga 2/);

    // Чужда фирма не вижда нашия кондоминиум.
    const fuori = await anteprima("impianti", csv, "x.csv", estranea);
    assert.match(fuori.dati.righe[0].errori.join(), /non trovato/);
  });

  test("артикул с начална наличност → движение ENTRATA, не написана наличност", async () => {
    const codice = unico("IMPART");
    const r = await anteprima(
      "articoli_magazzino",
      `Codice;Nome;Giacenza iniziale;Prezzo acquisto\n${codice};Fune Ø10;15;4,20\n`,
    );
    assert.equal(r.dati.righe[0].stato, "pronta", JSON.stringify(r.dati));
    assert.deepEqual(r.dati.righe[0].extra, { giacenzaIniziale: 15 });
    const i = await importa("articoli_magazzino", r.dati.righe);
    assert.equal(i.dati.importate, 1, JSON.stringify(i.dati));
    const a = await prisma.articoloMagazzino.findFirstOrThrow({
      where: { codice, tenantId },
      include: { movimenti: true },
    });
    assert.equal(a.quantita, 15);
    assert.equal(String(a.prezzoAcquisto), "4.2");
    assert.deepEqual(
      a.movimenti.map((m) => [m.tipo, m.quantita]),
      [["ENTRATA", 15]],
    );
    assert.match(a.movimenti[0].nota ?? "", /Giacenza iniziale/);
  });

  test("Excel (.xlsx) — първият лист", async () => {
    const forn = unico("ForXlsx");
    const enc = (t: string) => new TextEncoder().encode(t);
    const xlsx = creaZip(
      [
        {
          nome: "xl/workbook.xml",
          dati: enc(
            `<workbook xmlns:r="r"><sheets><sheet name="F" sheetId="1" r:id="rId1"/></sheets></workbook>`,
          ),
        },
        {
          nome: "xl/_rels/workbook.xml.rels",
          dati: enc(
            `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
          ),
        },
        {
          nome: "xl/worksheets/sheet1.xml",
          dati: enc(
            `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Ragione sociale</t></is></c><c r="B1" t="inlineStr"><is><t>P.IVA</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>${forn}</t></is></c><c r="B2"><v>12345678901</v></c></row></sheetData></worksheet>`,
          ),
        },
      ],
      new Date(),
    );
    const r = await anteprima("fornitori", xlsx, "fornitori.xlsx");
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.deepEqual(r.dati.righe[0].dati, {
      ragioneSociale: forn,
      partitaIva: "12345678901",
    });
  });
});

describe("прегледът на C6", () => {
  test("номерът на реда е от файла (празните редове се броят)", async () => {
    const f = unico("Riga");
    const r = await anteprima(
      "fornitori",
      `Ragione sociale\r\n\r\n${f} A\r\n\r\n\r\n${f} B\r\n`,
    );
    assert.deepEqual(
      r.dati.righe.map((x) => x.n),
      [3, 6],
    );
  });

  test("две едновременни внасяния на едни и същи редове → без дубли", async () => {
    const f = unico("Doppio");
    const righe: Riga[] = [
      {
        n: 2,
        stato: "pronta",
        dati: { ragioneSociale: `${f} A` },
        extra: {},
        errori: [],
      },
      {
        n: 3,
        stato: "pronta",
        dati: { ragioneSociale: `${f} B` },
        extra: {},
        errori: [],
      },
    ];
    const due = await Promise.all([
      importa("fornitori", righe),
      importa("fornitori", righe),
    ]);
    assert.deepEqual(
      due.map((x) => x.status),
      [200, 200],
    );
    assert.equal(
      due[0].dati.importate + due[1].dati.importate,
      2,
      JSON.stringify(due.map((x) => x.dati)),
    );
    assert.equal(
      await prisma.fornitore.count({
        where: { tenantId, ragioneSociale: { startsWith: f } },
      }),
      2,
    );
  });
});

describe("входът и достъпът", () => {
  test("липсваща задължителна колона → 422; празен файл → 422; непознат вид → 400", async () => {
    const m = await anteprima("fornitori", "Note\nx\n");
    assert.equal(m.status, 422);
    assert.match(m.dati.error ?? "", /Ragione sociale/);
    assert.equal(
      (await anteprima("fornitori", "Ragione sociale\n")).status,
      422,
    );
    assert.equal((await anteprima("utenti", "a\nb\n")).status, 400);
  });

  test("шаблонът: CSV с BOM и `;`; под ADMIN → 403", async () => {
    const r = await fetch(`${BASE}/api/import/modello?entita=impianti`, {
      headers: { Cookie: admin.cookieHeader() },
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(
      r.headers.get("content-disposition") ?? "",
      /modello_impianti\.csv/,
    );
    const t = await r.text();
    assert.ok(t.startsWith("Matricola;") || t.startsWith("﻿Matricola;"));
    const no = await fetch(`${BASE}/api/import/modello?entita=impianti`, {
      headers: { Cookie: responsabile.cookieHeader() },
    });
    assert.equal(no.status, 403);
    assert.equal(
      (
        await anteprima(
          "fornitori",
          "Ragione sociale\nX\n",
          "a.csv",
          responsabile,
        )
      ).status,
      403,
    );
  });

  test("CSV от италианския Excel (Windows-1252) се чете", async () => {
    const forn = unico("Perché");
    const bytes = Buffer.from(
      `Ragione sociale\r\n${forn} S.r.l.\r\n`,
      "latin1",
    );
    const r = await anteprima("fornitori", bytes);
    assert.equal(r.dati.righe[0].dati.ragioneSociale, `${forn} S.r.l.`);
  });

  test("веригата на одита е цяла", async () => {
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
