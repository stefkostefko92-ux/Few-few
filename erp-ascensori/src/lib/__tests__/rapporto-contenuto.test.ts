// Съдържанието на рапорта от записа (docs/spec/rapporto-intervento.md, т. 3, 10): едно и също на телефона и на
// сървъра — от реда в базата и от JSON-а, който браузърът е получил, излиза ЕДИН отпечатък.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  contenutoDaRiga,
  improntaContenuto,
  type Istantanea,
  type RigaRapporto,
} from "@/lib/rapporto/impronta";

const ISTANTANEA: Istantanea = {
  impianto: {
    matricola: "MI 2019/0042",
    indirizzo: "Via Monte Santo 8, Milano",
  },
  tecnico: "Luca Bianchi",
  ordine: { numero: "ODL-2026-0012", oggetto: "Guasto porte" },
  materiali: [],
  ruoloFirmatario: null,
};

const RIGA: RigaRapporto = {
  id: "11111111-1111-4111-8111-111111111111",
  tenantId: null,
  chiaveClient: null,
  dataOra: new Date("2026-12-02T08:10:30.500Z"),
  oraArrivo: "09:10",
  oraFine: null,
  ordineLavoroId: "7c2d9e10-3f4a-4b5c-8d6e-9f0a1b2c3d4e",
  tipoIntervento: "RIPARAZIONE",
  segnalato: null,
  statoArrivo: "FERMO",
  lavori: [
    {
      parte: "portePiano",
      azione: "sostituzione",
      descrizione: "Serratura",
      quantita: "1",
    },
    { parte: "inventata", azione: "x", descrizione: "", quantita: "" },
  ],
  proveFunzionamento: true,
  statoPartenza: "IN_SERVIZIO",
  esito: "RISOLTO",
  oreLavoro: "1.5",
  altriTecnici: null,
  descrizione: "Sostituita la serratura.",
  noteCliente: null,
  materiali: null,
  vFuni: true,
  vParacadute: false,
};

describe("il contenuto dalla riga", () => {
  test("normalizza: chiave, minuto di Roma, ore, testi vuoti, controlli, lavori validi", () => {
    const c = contenutoDaRiga(RIGA, ISTANTANEA);
    assert.equal(c.chiave, RIGA.id);
    assert.equal(c.dataOra, "2026-12-02T09:10");
    assert.equal(c.oreLavoro, "1.50");
    assert.equal(c.segnalato, "");
    assert.equal(c.altriTecnici, "");
    assert.equal(c.noteCliente, "");
    assert.equal(c.materiali, "");
    assert.equal(c.controlli.vFuni, true);
    assert.equal(c.controlli.vParacadute, false);
    assert.equal(c.controlli.vCitofonoAllarme, null);
    assert.equal(Object.keys(c.controlli).length, 8);
    assert.deepEqual(
      c.lavori.map((l) => l.parte),
      ["portePiano"],
      "la riga non valida non entra nel canone",
    );
    assert.equal(
      contenutoDaRiga(
        { ...RIGA, chiaveClient: "0b9c7a52-1d2e-4f3a-8b4c-5d6e7f8091a2" },
        ISTANTANEA,
      ).chiave,
      "0b9c7a52-1d2e-4f3a-8b4c-5d6e7f8091a2",
    );
  });

  test("la riga dal server (Date, Decimal) e il JSON nel browser (stringhe) danno la stessa impronta", async () => {
    const decimale = { toString: () => "1.5" };
    const json = JSON.parse(JSON.stringify(RIGA)) as RigaRapporto;
    const a = await improntaContenuto(
      contenutoDaRiga({ ...RIGA, oreLavoro: decimale }, ISTANTANEA),
    );
    const b = await improntaContenuto(contenutoDaRiga(json, ISTANTANEA));
    assert.equal(a, b);
    assert.match(a, /^[0-9a-f]{64}$/);
  });
});
