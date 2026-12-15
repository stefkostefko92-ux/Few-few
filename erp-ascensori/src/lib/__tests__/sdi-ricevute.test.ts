// Квитанциите от SDI — docs/spec/sdi-ricevute.md, критерий 1.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  leggiRicevutaSdi,
  progressivoDaNomeFile,
  ordinaPerImport,
  riguardaInvioPrecedente,
  DIMENSIONE_MASSIMA_RICEVUTA,
  MASSIMO_ERRORI_RICEVUTA,
  RICEVUTE_PER_RICHIESTA,
  FATTURE_PER_PACCHETTO,
  type RicevutaSdi,
} from "../sdi/ricevute";

const rc = `<?xml version="1.0" encoding="UTF-8"?>
<types:RicevutaConsegna xmlns:types="http://www.fatturapa.gov.it/sdi/messaggi/v1.0" versione="1.0">
  <IdentificativoSdI>111222333</IdentificativoSdI>
  <NomeFile>IT01234567890_0000A.xml</NomeFile>
  <Hash>abc</Hash>
  <DataOraRicezione>2026-12-01T10:00:00.000+01:00</DataOraRicezione>
  <DataOraConsegna>2026-12-01T10:05:00.000+01:00</DataOraConsegna>
  <Destinatario><Codice>0000000</Codice><Descrizione>Cassetto</Descrizione></Destinatario>
  <MessageId>123</MessageId>
</types:RicevutaConsegna>`;

const ns = `<?xml version="1.0" encoding="UTF-8"?>
<ns2:NotificaScarto xmlns:ns2="http://www.fatturapa.gov.it/sdi/messaggi/v1.0">
  <IdentificativoSdI>444</IdentificativoSdI>
  <NomeFile>IT01234567890_0000B.xml</NomeFile>
  <DataOraRicezione>2026-12-02T09:00:00+01:00</DataOraRicezione>
  <ListaErrori>
    <Errore><Codice>00404</Codice><Descrizione>Fattura duplicata</Descrizione></Errore>
    <Errore><Codice>00311</Codice><Descrizione>Codice destinatario &lt;non valido&gt;</Descrizione></Errore>
  </ListaErrori>
</ns2:NotificaScarto>`;

describe("видът и полетата", () => {
  test("RC с префикс: идентификатор, файл, датата на доставка", () => {
    assert.deepEqual(leggiRicevutaSdi(rc), {
      ok: true,
      ricevuta: {
        tipo: "RC",
        identificativoSdi: "111222333",
        nomeFile: "IT01234567890_0000A.xml",
        dataOra: new Date("2026-12-01T09:05:00.000Z"),
        ricezione: new Date("2026-12-01T09:00:00.000Z"),
        descrizione: null,
        errori: [],
        esito: null,
      },
    });
  });
  test("NS: всички грешки, с разкодирани знаци", () => {
    const r = leggiRicevutaSdi(ns);
    assert.ok(r.ok);
    assert.equal(r.ricevuta.tipo, "NS");
    assert.deepEqual(r.ricevuta.errori, [
      { codice: "00404", descrizione: "Fattura duplicata" },
      { codice: "00311", descrizione: "Codice destinatario <non valido>" },
    ]);
    assert.deepEqual(r.ricevuta.dataOra, new Date("2026-12-02T08:00:00Z"));
  });
  test("MC, DT, AT без префикс; NE с изход EC01/EC02", () => {
    const base = (root: string, extra = "") =>
      `<${root}><IdentificativoSdI>9</IdentificativoSdI><NomeFile>IT01234567890_0000C.xml</NomeFile><DataOraRicezione>2026-12-03T10:00:00Z</DataOraRicezione>${extra}</${root}>`;
    const tipo = (xml: string) => {
      const r = leggiRicevutaSdi(xml);
      return r.ok ? r.ricevuta.tipo : r.motivo;
    };
    assert.equal(
      tipo(
        base(
          "NotificaMancataConsegna",
          "<Descrizione>Casella piena</Descrizione>",
        ),
      ),
      "MC",
    );
    assert.equal(tipo(base("NotificaDecorrenzaTermini")), "DT");
    assert.equal(tipo(base("AttestazioneTrasmissioneFattura")), "AT");
    const ne = (esito: string) =>
      leggiRicevutaSdi(
        base(
          "NotificaEsito",
          `<EsitoCommittente><Esito>${esito}</Esito></EsitoCommittente>`,
        ),
      );
    const a = ne("EC01");
    const b = ne("EC02");
    assert.ok(a.ok && b.ok);
    assert.equal(a.ricevuta.esito, "EC01");
    assert.equal(b.ricevuta.esito, "EC02");
    const mc = leggiRicevutaSdi(
      base(
        "NotificaMancataConsegna",
        "<Descrizione>Casella piena</Descrizione>",
      ),
    );
    assert.ok(mc.ok);
    assert.equal(mc.ricevuta.descrizione, "Casella piena");
  });
});

describe("недоверен вход", () => {
  test("DOCTYPE/ENTITY — отказ; чужд XML и празно — не е квитанция", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>${rc.replace(/^<\?xml[^>]*>/, "")}`;
    assert.deepEqual(leggiRicevutaSdi(xxe), {
      ok: false,
      motivo: "File con DTD non accettato",
    });
    assert.deepEqual(leggiRicevutaSdi("<FatturaElettronica/>"), {
      ok: false,
      motivo: "Non è una ricevuta SdI",
    });
    assert.deepEqual(leggiRicevutaSdi(""), {
      ok: false,
      motivo: "Non è una ricevuta SdI",
    });
  });
  test("без идентификатор или име на файла — непълна", () => {
    assert.deepEqual(
      leggiRicevutaSdi(
        "<RicevutaConsegna><NomeFile>x.xml</NomeFile></RicevutaConsegna>",
      ),
      {
        ok: false,
        motivo: "Ricevuta incompleta (IdentificativoSdI o NomeFile)",
      },
    );
  });
  test("над 1 MB — отказ, без да се чете", () => {
    assert.equal(DIMENSIONE_MASSIMA_RICEVUTA, 1_000_000);
    assert.equal(RICEVUTE_PER_RICHIESTA, 50);
    assert.equal(FATTURE_PER_PACCHETTO, 200);
    assert.deepEqual(leggiRicevutaSdi("x".repeat(1_000_001)), {
      ok: false,
      motivo: "File troppo grande",
    });
  });
});

describe("враждебен вход — линейно време (преглед на C5)", () => {
  // Незатворени тагове правеха lazy regex-а квадратичен: 800 KB → 24,7 s.
  const враждебни: [string, string][] = [
    ["незатворен NomeFile", "<RicevutaConsegna>" + "<NomeFile ".repeat(80_000)],
    ["незатворен Errore", "<NotificaScarto>" + "<Errore>".repeat(80_000)],
    ["незатворена инструкция", "<?x".repeat(80_000)],
    ["незатворен коментар", "<!--".repeat(80_000)],
    [
      "дълбоко влагане",
      "<NotificaScarto>" +
        "<a>".repeat(60_000) +
        "<Codice>1</Codice>".repeat(10_000),
    ],
    [
      "ListaErrori без край",
      "<NotificaScarto>" + "<ListaErrori>".repeat(60_000),
    ],
  ];
  for (const [nome, xml] of враждебни)
    test(nome, () => {
      assert.ok(xml.length <= DIMENSIONE_MASSIMA_RICEVUTA, String(xml.length));
      const t0 = performance.now();
      const r = leggiRicevutaSdi(xml);
      const ms = performance.now() - t0;
      assert.equal(r.ok, false);
      assert.ok(ms < 250, `${nome}: ${ms.toFixed(0)} ms`);
    });
  test("грешките в една квитанция — до тавана", () => {
    const xml = `<NotificaScarto><IdentificativoSdI>1</IdentificativoSdI><NomeFile>IT01234567890_0000A.xml</NomeFile><ListaErrori>${"<Errore><Codice>1</Codice><Descrizione>x</Descrizione></Errore>".repeat(5000)}</ListaErrori></NotificaScarto>`;
    const r = leggiRicevutaSdi(xml);
    assert.ok(r.ok);
    assert.equal(r.ricevuta.errori.length, MASSIMO_ERRORI_RICEVUTA);
  });
  test("CDATA и коментари преди корена не го крият", () => {
    const r = leggiRicevutaSdi(
      `<?xml version="1.0"?><!-- da PEC --><RicevutaConsegna><IdentificativoSdI><![CDATA[5]]></IdentificativoSdI><NomeFile>IT01234567890_0000A.xml</NomeFile></RicevutaConsegna>`,
    );
    // CDATA не се ползва от SDI: полето е празно → непълна, не грешно поле.
    assert.deepEqual(r, {
      ok: false,
      motivo: "Ricevuta incompleta (IdentificativoSdI o NomeFile)",
    });
  });
});

describe("редът при импорт и предишното подаване", () => {
  const r = (
    tipo: RicevutaSdi["tipo"],
    ricezione: string | null,
  ): RicevutaSdi => ({
    tipo,
    identificativoSdi: "1",
    nomeFile: "x",
    dataOra: null,
    ricezione: ricezione ? new Date(ricezione) : null,
    descrizione: null,
    errori: [],
    esito: null,
  });
  test("първо квитанциите за подаването, после изходите от получателя; по дата", () => {
    const ne = r("NE", "2026-12-01T08:00:00Z");
    const rc = r("RC", "2026-12-01T10:00:00Z");
    const ns = r("NS", "2026-11-30T10:00:00Z");
    const at = r("AT", null);
    const dt = r("DT", null);
    assert.deepEqual(
      ordinaPerImport([
        { i: 0, r: ne },
        { i: 1, r: dt },
        { i: 2, r: rc },
        { i: 3, r: at },
        { i: 4, r: ns },
      ]).map((x) => x.i),
      [4, 2, 3, 0, 1],
    );
  });
  test("квитанция за подаване, отхвърлено преди последното преиздаване → само факт", () => {
    const scarto = new Date("2026-12-01T10:00:00Z");
    // Същото (или по-старо) подаване като отхвърленото, фактурата вече е преиздадена.
    assert.equal(
      riguardaInvioPrecedente(
        r("NS", "2026-12-01T10:00:00Z"),
        scarto,
        "INVIATA",
      ),
      true,
    );
    assert.equal(
      riguardaInvioPrecedente(
        r("RC", "2026-11-30T10:00:00Z"),
        scarto,
        "GENERATA",
      ),
      true,
    );
    // Новото подаване — след отказа.
    assert.equal(
      riguardaInvioPrecedente(
        r("RC", "2026-12-02T10:00:00Z"),
        scarto,
        "INVIATA",
      ),
      false,
    );
    // Още е отхвърлена: квитанцията не може да е за по-ново подаване, но не е „стара“ спрямо цикъл.
    assert.equal(
      riguardaInvioPrecedente(
        r("NS", "2026-12-01T10:00:00Z"),
        scarto,
        "SCARTATA",
      ),
      false,
    );
    // Без отказ досега, без дата или изход от получателя — не се преценява.
    assert.equal(
      riguardaInvioPrecedente(r("NS", "2026-12-01T10:00:00Z"), null, "INVIATA"),
      false,
    );
    assert.equal(
      riguardaInvioPrecedente(r("RC", null), scarto, "INVIATA"),
      false,
    );
    assert.equal(
      riguardaInvioPrecedente(
        r("NE", "2026-11-01T10:00:00Z"),
        scarto,
        "CONSEGNATA",
      ),
      false,
    );
  });
});

describe("името на файла → прогресивен код", () => {
  test("само за P. IVA на фирмата, с или без .xml/.p7m", () => {
    assert.equal(
      progressivoDaNomeFile("IT01234567890_0000A.xml", "01234567890"),
      "0000A",
    );
    assert.equal(
      progressivoDaNomeFile("it01234567890_0000a.XML", "01234567890"),
      "0000A",
    );
    assert.equal(
      progressivoDaNomeFile("IT01234567890_0000A.xml.p7m", "01234567890"),
      "0000A",
    );
    assert.equal(
      progressivoDaNomeFile("IT09999999999_0000A.xml", "01234567890"),
      null,
    );
    assert.equal(progressivoDaNomeFile("scherzo.xml", "01234567890"), null);
  });
});
