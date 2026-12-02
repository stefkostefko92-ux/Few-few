// Пакет XML и квитанциите от SDI — docs/spec/sdi-ricevute.md, критерий 2,
// през реална база (демо фирмата: P. IVA 12345678903, Studio Bianchi с
// реквизити за SDI).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { BASE, comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let direzione: Sessione;
let responsabile: Sessione;
let studioId: string;
const PIVA = "12345678903";

after(() => prisma.$disconnect());

before(async () => {
  direzione = await comeRuolo("DIREZIONE");
  responsabile = await comeRuolo("RESPONSABILE");
  const lista = await direzione.get<{
    righe: { id: string; ragioneSociale: string | null }[];
  }>("/api/amministratori?size=50");
  const studio = lista.dati.righe.find((r) =>
    r.ragioneSociale?.includes("Bianchi"),
  );
  assert.ok(studio);
  studioId = studio.id;
});

/** Издадена фактура, годна за SDI. */
async function emessa(conCliente = true) {
  const f = await direzione.post<{ id: string; numero: string }>(
    "/api/fatture",
    {
      oggetto: unico("SdI"),
      amministratoreId: conCliente ? studioId : null,
      tipo: "EMESSA",
    },
  );
  assert.equal(f.status, 201, JSON.stringify(f.dati));
  await direzione.post(`/api/fatture/${f.dati.id}/voci`, {
    descrizione: "Manutenzione ordinaria impianto",
    quantita: "1",
    prezzoUnitario: "200.00",
    aliquotaIva: "22",
  });
  const e = await direzione.patch(`/api/fatture/${f.dati.id}/stato`, {
    stato: "EMESSA",
  });
  assert.equal(e.status, 200, JSON.stringify(e.dati));
  return f.dati;
}

async function pacchetto(ids: string[]) {
  return fetch(`${BASE}/api/sdi/pacchetto`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: direzione.cookieHeader(),
    },
    body: JSON.stringify({ ids }),
  });
}

const prog = async (id: string) =>
  (await prisma.fattura.findUniqueOrThrow({ where: { id } }))
    .progressivoInvio as string;

const stato = async (id: string) =>
  (await prisma.fattura.findUniqueOrThrow({ where: { id } })).statoSdi;

const ricevuta = (
  radice: string,
  nomeFile: string,
  idSdi: string,
  extra = "",
  ricezione = "2026-12-01T10:00:00+01:00",
) =>
  `<?xml version="1.0" encoding="UTF-8"?><ns2:${radice} xmlns:ns2="http://www.fatturapa.gov.it/sdi/messaggi/v1.0"><IdentificativoSdI>${idSdi}</IdentificativoSdI><NomeFile>${nomeFile}</NomeFile><DataOraRicezione>${ricezione}</DataOraRicezione>${extra}</ns2:${radice}>`;

const importa = (files: { nome: string; contenuto: string }[]) =>
  direzione.post<Esiti>("/api/sdi/ricevute", { files });

interface Esiti {
  esiti: { file: string; esito: string; motivo?: string; statoSdi?: string }[];
}

describe("пакетът и „подадена“", () => {
  test("ZIP с годните; неготовата — извън пакета; статус GENERATA → INVIATA", async () => {
    const buona = await emessa();
    const monca = await emessa(false);
    const r = await pacchetto([buona.id, monca.id]);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "application/zip");
    assert.equal(r.headers.get("x-fatture-incluse"), "1");
    assert.equal(r.headers.get("x-fatture-escluse"), "1");
    const zip = Buffer.from(await r.arrayBuffer());
    assert.equal(zip.subarray(0, 4).toString("hex"), "504b0304");
    const p = await prog(buona.id);
    assert.ok(zip.includes(Buffer.from(`IT${PIVA}_${p}.xml`)));
    assert.ok(zip.includes(Buffer.from("ESCLUSE.txt")));
    assert.equal(await stato(buona.id), "GENERATA");
    assert.equal(await stato(monca.id), "NON_INVIATA");

    // Същият файл като единичното сваляне.
    const solo = await fetch(`${BASE}/api/fatture/${buona.id}/xml`, {
      headers: { Cookie: direzione.cookieHeader() },
    });
    assert.match(
      solo.headers.get("content-disposition") ?? "",
      new RegExp(`IT${PIVA}_${p}\\.xml`),
    );

    const t = await direzione.patch(`/api/fatture/${buona.id}/sdi`, {
      stato: "INVIATA",
    });
    assert.equal(t.status, 200, JSON.stringify(t.dati));
    assert.equal(await stato(buona.id), "INVIATA");

    const nessuna = await pacchetto([monca.id]);
    assert.equal(nessuna.status, 422);
  });
});

describe("импортът на квитанциите", () => {
  async function trasmessa() {
    const f = await emessa();
    await pacchetto([f.id]);
    await direzione.patch(`/api/fatture/${f.id}/sdi`, { stato: "INVIATA" });
    return { ...f, nomeFile: `IT${PIVA}_${await prog(f.id)}.xml` };
  }

  test("RC → CONSEGNATA; втори път — „già importata“", async () => {
    const f = await trasmessa();
    const file = {
      nome: f.nomeFile.replace(".xml", "_RC_001.xml"),
      contenuto: ricevuta("RicevutaConsegna", f.nomeFile, "9001"),
    };
    const r = await direzione.post<Esiti>("/api/sdi/ricevute", {
      files: [file],
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.esiti[0].esito, "importata");
    assert.equal(r.dati.esiti[0].statoSdi, "CONSEGNATA");
    assert.equal(await stato(f.id), "CONSEGNATA");
    const di_nuovo = await direzione.post<Esiti>("/api/sdi/ricevute", {
      files: [file],
    });
    assert.equal(di_nuovo.dati.esiti[0].esito, "gia_importata");
    assert.equal(
      await prisma.notificaSdi.count({ where: { fatturaId: f.id } }),
      1,
    );
    const traccia = await prisma.auditLog.findFirst({
      where: { entita: "fatture", entitaId: f.id, azione: "STATE_CHANGE" },
      orderBy: { seq: "desc" },
    });
    assert.match(JSON.stringify(traccia?.dettagli), /importazione ricevute/);
  });

  test("NS → SCARTATA със срок за преиздаване и грешките", async () => {
    const f = await trasmessa();
    const r = await direzione.post<Esiti>("/api/sdi/ricevute", {
      files: [
        {
          nome: f.nomeFile.replace(".xml", "_NS_001.xml"),
          contenuto: ricevuta(
            "NotificaScarto",
            f.nomeFile,
            "9002",
            "<ListaErrori><Errore><Codice>00404</Codice><Descrizione>Fattura duplicata</Descrizione></Errore></ListaErrori>",
          ),
        },
      ],
    });
    assert.equal(r.dati.esiti[0].esito, "importata");
    const dopo = await prisma.fattura.findUniqueOrThrow({
      where: { id: f.id },
      include: { notificheSdi: true },
    });
    assert.equal(dopo.statoSdi, "SCARTATA");
    assert.ok(dopo.scadenzaRinvioSdi);
    assert.deepEqual(dopo.notificheSdi[0].errori, [
      { codice: "00404", descrizione: "Fattura duplicata" },
    ]);
  });

  test("RC върху GENERATA: квитанцията доказва подаването → INVIATA с датата на SDI, после CONSEGNATA", async () => {
    const f = await emessa();
    await pacchetto([f.id]);
    assert.equal(await stato(f.id), "GENERATA");
    const nomeFile = `IT${PIVA}_${await prog(f.id)}.xml`;
    const r = await importa([
      {
        nome: nomeFile.replace(".xml", "_RC_001.xml"),
        contenuto: ricevuta("RicevutaConsegna", nomeFile, "9101"),
      },
    ]);
    assert.equal(r.dati.esiti[0].esito, "importata", JSON.stringify(r.dati));
    const dopo = await prisma.fattura.findUniqueOrThrow({
      where: { id: f.id },
    });
    assert.equal(dopo.statoSdi, "CONSEGNATA");
    assert.equal(
      dopo.dataInvioSdi?.toISOString(),
      "2026-12-01T09:00:00.000Z",
      "датата, на която SDI е получила файла",
    );
  });

  test("NE преди RC в един пакет → и двете; NE сам → чака, без запис", async () => {
    const a = await trasmessa();
    const ne = (f: { nomeFile: string }, id: string) => ({
      nome: f.nomeFile.replace(".xml", "_NE_001.xml"),
      contenuto: ricevuta(
        "NotificaEsito",
        f.nomeFile,
        id,
        "<EsitoCommittente><Esito>EC01</Esito></EsitoCommittente>",
        "2026-12-01T09:00:00+01:00",
      ),
    });
    const rc = (f: { nomeFile: string }, id: string) => ({
      nome: f.nomeFile.replace(".xml", "_RC_001.xml"),
      contenuto: ricevuta("RicevutaConsegna", f.nomeFile, id),
    });
    const insieme = await importa([ne(a, "9201"), rc(a, "9201")]);
    assert.deepEqual(
      insieme.dati.esiti.map((e) => [e.esito, e.statoSdi]),
      [
        ["importata", "ACCETTATA"],
        ["importata", "CONSEGNATA"],
      ],
    );
    assert.equal(await stato(a.id), "ACCETTATA");

    const b = await trasmessa();
    const presto = await importa([ne(b, "9202")]);
    assert.equal(presto.dati.esiti[0].esito, "scartata");
    assert.match(presto.dati.esiti[0].motivo ?? "", /importare prima/);
    assert.equal(
      await prisma.notificaSdi.count({ where: { fatturaId: b.id } }),
      0,
    );
    await importa([rc(b, "9202")]);
    const poi = await importa([ne(b, "9202")]);
    assert.equal(poi.dati.esiti[0].esito, "importata", "не е „изразходвана“");
    assert.equal(await stato(b.id), "ACCETTATA");
  });

  test("същата квитанция с друго име на файла → „già importata“", async () => {
    const f = await trasmessa();
    const contenuto = ricevuta("RicevutaConsegna", f.nomeFile, "9301");
    await importa([{ nome: "rc.xml", contenuto }]);
    const di_nuovo = await importa([{ nome: "rc (1).xml", contenuto }]);
    assert.equal(di_nuovo.dati.esiti[0].esito, "gia_importata");
  });

  test("NS за подаване отпреди преиздаването → само факт, статусът не се връща", async () => {
    const f = await trasmessa();
    const ns = (id: string, ricezione: string) => ({
      nome: `${id}.xml`,
      contenuto: ricevuta(
        "NotificaScarto",
        f.nomeFile,
        id,
        "<ListaErrori><Errore><Codice>00200</Codice><Descrizione>x</Descrizione></Errore></ListaErrori>",
        ricezione,
      ),
    });
    await importa([ns("9401", "2026-11-20T10:00:00+01:00")]);
    assert.equal(await stato(f.id), "SCARTATA");
    // Преиздаване и ново подаване.
    for (const statoSdi of ["GENERATA", "INVIATA"]) {
      const p = await direzione.patch(`/api/fatture/${f.id}/sdi`, {
        stato: statoSdi,
      });
      assert.equal(p.status, 200, JSON.stringify(p.dati));
    }
    // По-старо отхвърлено подаване, неимпортирано досега.
    const vecchia = await importa([ns("9400", "2026-11-19T10:00:00+01:00")]);
    assert.equal(vecchia.dati.esiti[0].esito, "importata");
    assert.equal(vecchia.dati.esiti[0].statoSdi, "INVIATA");
    assert.equal(await stato(f.id), "INVIATA");
    // Квитанцията за новото подаване мести статуса.
    const nuova = await importa([
      {
        nome: "rc.xml",
        contenuto: ricevuta(
          "RicevutaConsegna",
          f.nomeFile,
          "9402",
          "",
          "2026-11-22T10:00:00+01:00",
        ),
      },
    ]);
    assert.equal(nuova.dati.esiti[0].statoSdi, "CONSEGNATA");
  });

  test("непозната, чужда и неквитанция — по файл, без запис", async () => {
    const r = await direzione.post<Esiti>("/api/sdi/ricevute", {
      files: [
        {
          nome: "x_RC_001.xml",
          contenuto: ricevuta(
            "RicevutaConsegna",
            "IT09999999999_ZZZZZ.xml",
            "1",
          ),
        },
        { nome: "fattura.xml", contenuto: "<FatturaElettronica/>" },
        {
          nome: "xxe.xml",
          contenuto: `<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><RicevutaConsegna/>`,
        },
      ],
    });
    assert.deepEqual(
      r.dati.esiti.map((e) => [e.esito, e.motivo]),
      [
        ["scartata", "Fattura non trovata per IT09999999999_ZZZZZ.xml"],
        ["scartata", "Non è una ricevuta SdI"],
        ["scartata", "File con DTD non accettato"],
      ],
    );
  });

  test("RESPONSABILE → 403; веригата на одита е цяла", async () => {
    assert.equal(
      (
        await responsabile.post("/api/sdi/ricevute", {
          files: [{ nome: "a.xml", contenuto: "<a/>" }],
        })
      ).status,
      403,
    );
    const admin = await comeRuolo("ADMIN");
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
