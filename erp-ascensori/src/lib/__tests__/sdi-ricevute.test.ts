// Квитанциите от SDI — docs/spec/sdi-ricevute.md, критерий 1.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  leggiRicevutaSdi,
  progressivoDaNomeFile,
  DIMENSIONE_MASSIMA_RICEVUTA,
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
    assert.deepEqual(leggiRicevutaSdi("x".repeat(1_000_001)), {
      ok: false,
      motivo: "File troppo grande",
    });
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
