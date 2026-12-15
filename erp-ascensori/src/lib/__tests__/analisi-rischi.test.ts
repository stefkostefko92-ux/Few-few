// Анализ на рисковете → оферта — docs/spec/analisi-rischi.md, т. 1–4.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  CATALOGO_RISCHI,
  GRUPPI_RISCHI,
  ESITI_RISCHIO,
  CODICI_ASSENTI,
  vociAnalisiSchema,
  riepilogoAnalisi,
  righePreventivoAnalisi,
  oggettoPreventivoAnalisi,
  NOTA_PREVENTIVO_ANALISI,
  ETICHETTA_PRIORITA,
  ETICHETTA_ESITO_RISCHIO,
} from "../analisi-rischi";

describe("каталогът (т. 1)", () => {
  test("уникални кодове, само A/B/C, всяка група — в списъка", () => {
    const codici = CATALOGO_RISCHI.map((r) => r.codice);
    assert.equal(new Set(codici).size, codici.length);
    for (const r of CATALOGO_RISCHI) {
      assert.ok(["A", "B", "C"].includes(r.priorita), r.codice);
      assert.ok(GRUPPI_RISCHI.includes(r.gruppo), r.codice);
      assert.ok(r.titolo.length > 3 && r.misura.length > 3, r.codice);
    }
    for (const g of GRUPPI_RISCHI)
      assert.ok(
        CATALOGO_RISCHI.some((r) => r.gruppo === g),
        g,
      );
  });
  test("номерата 1–74 без тези, които публичният акт не съдържа", () => {
    assert.deepEqual(CODICI_ASSENTI, [2, 4, 5, 16, 17, 39, 57, 61, 65]);
    const numeri = new Set(CATALOGO_RISCHI.map((r) => parseInt(r.codice, 10)));
    const attesi = Array.from({ length: 74 }, (_, i) => i + 1).filter(
      (n) => !CODICI_ASSENTI.includes(n),
    );
    assert.deepEqual(
      [...numeri].sort((a, b) => a - b),
      attesi,
    );
    assert.equal(CATALOGO_RISCHI.length, 66, "50a, 50b, 54a, 60a");
  });
});

describe("валидацията (т. 2)", () => {
  test("познат код и изход; бележката е по избор и ограничена", () => {
    assert.deepEqual(ESITI_RISCHIO, [
      "CONFORME",
      "NON_CONFORME",
      "NON_APPLICABILE",
      "DA_VERIFICARE",
    ]);
    assert.equal(
      vociAnalisiSchema.safeParse({
        "3": { esito: "NON_CONFORME", nota: "Gradino di 4 cm" },
        "50a": { esito: "CONFORME" },
      }).success,
      true,
    );
    assert.equal(
      vociAnalisiSchema.safeParse({ "2": { esito: "CONFORME" } }).success,
      false,
      "номер, който го няма в каталога",
    );
    assert.equal(
      vociAnalisiSchema.safeParse({ "3": { esito: "FORSE" } }).success,
      false,
    );
    assert.equal(
      vociAnalisiSchema.safeParse({
        "3": { esito: "NON_CONFORME", nota: "x".repeat(501) },
      }).success,
      false,
    );
  });
});

describe("обобщението (т. 3)", () => {
  test("несъответствия по приоритет, остатък, процент обходени", () => {
    const r = riepilogoAnalisi({
      "3": { esito: "NON_CONFORME" }, // A
      "30": { esito: "NON_CONFORME" }, // A
      "6": { esito: "NON_CONFORME" }, // B
      "1": { esito: "CONFORME" },
      "74": { esito: "NON_APPLICABILE" },
      "9": { esito: "DA_VERIFICARE" },
    });
    assert.deepEqual(r.nonConformi, { A: 2, B: 1, C: 0 });
    assert.equal(r.totale, 66);
    assert.equal(r.esaminati, 5);
    assert.equal(r.daVerificare, 61);
    assert.equal(r.percentuale, 8, "5 от 66, закръглено");
  });
});

describe("редовете за офертата (т. 4)", () => {
  test("A преди B; в приоритета — по кода числово; с бележката", () => {
    const righe = righePreventivoAnalisi({
      "52": { esito: "NON_CONFORME" }, // B
      "50a": { esito: "NON_CONFORME", nota: "Assente" }, // B
      "6": { esito: "NON_CONFORME" }, // B
      "3": { esito: "NON_CONFORME" }, // A
      "1": { esito: "CONFORME" },
      "9": { esito: "DA_VERIFICARE" },
    });
    assert.deepEqual(
      righe.map((r) => r.codice),
      ["3", "6", "50a", "52"],
    );
    assert.match(righe[0].descrizione, /^Rischio n\. 3 — .+: .+/);
    assert.match(righe[2].descrizione, /\(Assente\)$/);
    for (const r of righe) {
      assert.equal(r.quantita, 1);
      assert.equal(r.prezzoUnitario, 0);
    }
    assert.deepEqual(righePreventivoAnalisi({}), []);
  });
  test("предметът и бележката на черновата", () => {
    assert.equal(
      oggettoPreventivoAnalisi(
        "MI-2024-0158",
        new Date("2026-11-30T23:30:00Z"),
      ),
      "Ammodernamento impianto MI-2024-0158 — analisi dei rischi del 01/12/2026",
    );
    assert.match(NOTA_PREVENTIVO_ANALISI, /prezzi/i);
    assert.match(NOTA_PREVENTIVO_ANALISI, /aliquot/i);
  });
});

describe("етикетите", () => {
  test("всеки приоритет и изход има име за човека", () => {
    assert.deepEqual(Object.keys(ETICHETTA_PRIORITA), ["A", "B", "C"]);
    assert.deepEqual(Object.keys(ETICHETTA_ESITO_RISCHIO), [...ESITI_RISCHIO]);
    for (const v of [
      ...Object.values(ETICHETTA_PRIORITA),
      ...Object.values(ETICHETTA_ESITO_RISCHIO),
    ])
      assert.ok(v.length > 3);
  });
});
