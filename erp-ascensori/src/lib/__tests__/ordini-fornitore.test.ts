// Поръчки към доставчици — docs/spec/ordini-fornitore.md, т. 1–5.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  STATI_ORDINE_FORNITORE,
  transizioneManualeAmmessa,
  righeModificabili,
  propostaRiordino,
  SENZA_FORNITORE,
  erroriRicevimento,
  statoDopoRicevimento,
  totaleOrdineCents,
  totaleRigaCents,
  RE_PREZZO_FORNITORE,
  QUANTITA_MASSIMA_RIGA,
  rigaOrdineSchema,
  righeOrdineSchema,
  ricevibile,
  AVVERTENZA_ORDINE_FORNITORE,
  ETICHETTA_STATO_ORDINE_FORNITORE,
  MIN_MOTIVO_CHIUSURA,
  MASSIMO_RIGHE_ORDINE,
  TOTALE_MASSIMO_CENTS,
} from "../ordini-fornitore";

describe("преходите (т. 1)", () => {
  test("на ръка само изпращане и анулиране; получаването е отделен път", () => {
    assert.deepEqual(STATI_ORDINE_FORNITORE, [
      "BOZZA",
      "INVIATO",
      "PARZIALE",
      "RICEVUTO",
      "ANNULLATO",
      "CHIUSO",
    ]);
    assert.equal(transizioneManualeAmmessa("BOZZA", "INVIATO"), true);
    assert.equal(transizioneManualeAmmessa("BOZZA", "ANNULLATO"), true);
    assert.equal(transizioneManualeAmmessa("INVIATO", "ANNULLATO"), true);
    // Частично получена — само „a saldo“, с причина.
    assert.equal(transizioneManualeAmmessa("PARZIALE", "CHIUSO"), true);
    assert.equal(MIN_MOTIVO_CHIUSURA, 5);
    for (const da of ["BOZZA", "INVIATO", "RICEVUTO", "ANNULLATO"] as const)
      assert.equal(transizioneManualeAmmessa(da, "CHIUSO"), false, da);
    for (const [da, a] of [
      ["INVIATO", "RICEVUTO"],
      ["INVIATO", "PARZIALE"],
      ["PARZIALE", "ANNULLATO"],
      ["RICEVUTO", "INVIATO"],
      ["ANNULLATO", "BOZZA"],
      ["BOZZA", "RICEVUTO"],
    ] as const)
      assert.equal(transizioneManualeAmmessa(da, a), false, `${da}→${a}`);
  });
  test("получаване — само от изпратена или частично получена", () => {
    assert.equal(ricevibile("INVIATO"), true);
    assert.equal(ricevibile("PARZIALE"), true);
    for (const st of ["BOZZA", "RICEVUTO", "ANNULLATO", "CHIUSO"] as const)
      assert.equal(ricevibile(st), false, st);
  });
  test("всяко състояние има етикет; PARZIALE е за стоката, не за плащане", () => {
    assert.deepEqual(Object.keys(ETICHETTA_STATO_ORDINE_FORNITORE), [
      ...STATI_ORDINE_FORNITORE,
    ]);
    assert.equal(
      ETICHETTA_STATO_ORDINE_FORNITORE.PARZIALE,
      "Ricevuto in parte",
    );
  });
  test("редовете — само в чернова (т. 2)", () => {
    assert.equal(righeModificabili("BOZZA"), true);
    for (const s of [
      "INVIATO",
      "PARZIALE",
      "RICEVUTO",
      "ANNULLATO",
      "CHIUSO",
    ] as const)
      assert.equal(righeModificabili(s), false, s);
  });
});

describe("предложението (т. 3)", () => {
  test("под минимума, 2 × минимум − наличност, без вече поръчаното, по доставчик", () => {
    const g = propostaRiordino(
      [
        // 2×10−4 = 16, поръчани 6 → 10
        { id: "a", quantita: 4, sogliaMinima: 10, fornitoreId: "f1" },
        // над минимума — не
        { id: "b", quantita: 10, sogliaMinima: 10, fornitoreId: "f1" },
        // 2×3−2 = 4
        { id: "c", quantita: 2, sogliaMinima: 3, fornitoreId: "f2" },
        // без доставчик: 2×1−0 = 2
        { id: "d", quantita: 0, sogliaMinima: 1, fornitoreId: null },
        // вече поръчано достатъчно — не
        { id: "e", quantita: 1, sogliaMinima: 5, fornitoreId: "f2" },
      ],
      new Map([
        ["a", 6],
        ["e", 9],
      ]),
    );
    assert.deepEqual(g, [
      { fornitoreId: "f1", righe: [{ articoloId: "a", quantita: 10 }] },
      { fornitoreId: "f2", righe: [{ articoloId: "c", quantita: 4 }] },
      {
        fornitoreId: SENZA_FORNITORE,
        righe: [{ articoloId: "d", quantita: 2 }],
      },
    ]);
  });
  test("минимум 0 — никога под него; поръчаното покрива; иначе до 2 × минимум", () => {
    assert.deepEqual(
      propostaRiordino(
        [{ id: "x", quantita: 0, sogliaMinima: 0, fornitoreId: "f" }],
        new Map(),
      ),
      [],
    );
    assert.deepEqual(
      propostaRiordino(
        [{ id: "y", quantita: 9, sogliaMinima: 10, fornitoreId: "f" }],
        new Map([["y", 11]]),
      ),
      [],
    );
    const [k] = propostaRiordino(
      [{ id: "z", quantita: 9, sogliaMinima: 10, fornitoreId: "f" }],
      new Map([["z", 10]]),
    );
    assert.deepEqual(k.righe, [{ articoloId: "z", quantita: 1 }]);
    // Минимумът е огромен → редът спира на тавана, не чупи черновата.
    const [g] = propostaRiordino(
      [{ id: "w", quantita: 0, sogliaMinima: 900_000, fornitoreId: "f" }],
      new Map(),
    );
    assert.equal(g.righe[0].quantita, QUANTITA_MASSIMA_RIGA);
  });
});

describe("получаването (т. 4–5)", () => {
  const righe = [
    { id: "r1", quantita: 10, quantitaRicevuta: 4 },
    { id: "r2", quantita: 5, quantitaRicevuta: 0 },
  ];
  test("до остатъка; повече или отрицателно — грешка по ред; непознат ред", () => {
    assert.deepEqual(
      erroriRicevimento(righe, [
        { rigaId: "r1", quantita: 6 },
        { rigaId: "r2", quantita: 0 },
      ]),
      [],
    );
    assert.deepEqual(
      erroriRicevimento(righe, [{ rigaId: "r1", quantita: 7 }]).map(
        (e) => e.rigaId,
      ),
      ["r1"],
    );
    assert.equal(
      erroriRicevimento(righe, [{ rigaId: "r2", quantita: -1 }]).length,
      1,
    );
    assert.equal(
      erroriRicevimento(righe, [{ rigaId: "rX", quantita: 1 }]).length,
      1,
    );
    assert.equal(
      erroriRicevimento(righe, [
        { rigaId: "r1", quantita: 1 },
        { rigaId: "r1", quantita: 1 },
      ]).length,
      1,
      "един ред два пъти",
    );
    assert.equal(erroriRicevimento(righe, []).length, 1, "празно получаване");
  });
  test("всичко получено → RICEVUTO, иначе PARZIALE", () => {
    assert.equal(
      statoDopoRicevimento([
        { quantita: 10, quantitaRicevuta: 10 },
        { quantita: 5, quantitaRicevuta: 5 },
      ]),
      "RICEVUTO",
    );
    assert.equal(
      statoDopoRicevimento([
        { quantita: 10, quantitaRicevuta: 10 },
        { quantita: 5, quantitaRicevuta: 1 },
      ]),
      "PARZIALE",
    );
  });
});

describe("тоталът", () => {
  test("в центове, half-up по ред; цената — до 4 десетични, без закръгляне преди умножението", () => {
    assert.equal(
      totaleOrdineCents([
        { quantita: 3, prezzoUnitario: "7,90" },
        { quantita: 2, prezzoUnitario: "0.005" },
      ]),
      2370 + 1,
    );
    // 1000 винта по 0,0045 € = 4,50 €, не 0,00 € и не 10,00 €
    assert.equal(totaleRigaCents(1000, "0,0045"), 450);
    // 1 × 0,0049 = 0,0049 → 0,00; 1 × 0,005 → 0,01 (half-up)
    assert.equal(totaleRigaCents(1, "0.0049"), 0);
    assert.equal(totaleRigaCents(1, "0.005"), 1);
    assert.equal(totaleOrdineCents([]), 0);
  });
  test("редът: формат на цената, количество 1…таван, описание", () => {
    for (const p of ["7", "7,9", "7.90", "0,0045", "12345678.1234"])
      assert.ok(RE_PREZZO_FORNITORE.test(p), p);
    for (const p of ["", "-1", "1,23456", "1.2.3", "abc", "123456789"])
      assert.equal(RE_PREZZO_FORNITORE.test(p), false, p);
    assert.equal(QUANTITA_MASSIMA_RIGA, 1_000_000);
    const ok = { descrizione: " Funi ", quantita: 2, prezzoUnitario: "3,5" };
    assert.equal(rigaOrdineSchema.parse(ok).descrizione, "Funi");
    for (const cattivo of [
      { ...ok, quantita: 0 },
      { ...ok, quantita: 1.5 },
      { ...ok, quantita: QUANTITA_MASSIMA_RIGA + 1 },
      { ...ok, descrizione: "  " },
      { ...ok, prezzoUnitario: "1,23456" },
      { ...ok, articoloId: "non-uuid" },
    ])
      assert.equal(
        rigaOrdineSchema.safeParse(cattivo).success,
        false,
        JSON.stringify(cattivo),
      );
    assert.equal(righeOrdineSchema.safeParse([]).success, false);
    assert.equal(MASSIMO_RIGHE_ORDINE, 200);
    assert.equal(
      righeOrdineSchema.safeParse(Array(201).fill(ok)).success,
      false,
      "над 200 реда",
    );
    // Тотал над колоната Decimal(12,2) → отказ при валидацията, не 500.
    assert.equal(TOTALE_MASSIMO_CENTS, 999_999_999_999);
    assert.equal(
      righeOrdineSchema.safeParse([
        { ...ok, quantita: 1_000_000, prezzoUnitario: "99999999" },
      ]).success,
      false,
    );
  });
});

describe("хартията", () => {
  test("предупреждението казва „без ДДС“ и „не е фискален“", () => {
    assert.match(AVVERTENZA_ORDINE_FORNITORE, /IVA esclusa/);
    assert.match(
      AVVERTENZA_ORDINE_FORNITORE,
      /non costituisce documento fiscale/,
    );
  });
});
