// Опашката на телефона — решенията без IndexedDB (docs/spec/rapportino-offline.md,
// т. 3, 6, 7).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  esitoRisposta,
  attesaDopo,
  ATTESA_MAX_MS,
  ATTESA_MIN_MS,
  daInviare,
  firmaDaRifare,
  type VoceCoda,
} from "../coda-offline";

const voce = (v: Partial<VoceCoda>): VoceCoda => ({
  chiave: "k",
  utenteId: "u1",
  ordineId: "o1",
  creataAt: "2026-12-01T10:00:00.000Z",
  tentativi: 0,
  prossimoTentativoAt: null,
  stato: "attesa",
  rapportino: { descrizione: "x" },
  ...v,
});

describe("отговорът на сървъра", () => {
  test("2xx — готово", () => {
    assert.equal(esitoRisposta(200), "fatto");
    assert.equal(esitoRisposta(201), "fatto");
  });
  test("без мрежа, 5xx, 408 и 429 — нов опит", () => {
    for (const s of [0, 500, 502, 503, 408, 429])
      assert.equal(esitoRisposta(s), "riprova", String(s));
  });
  test("401 — чака нов вход, не се губи", () => {
    assert.equal(esitoRisposta(401), "accesso");
  });
  test("друг 4xx — спира и чака човек", () => {
    for (const s of [400, 403, 404, 409, 422])
      assert.equal(esitoRisposta(s), "rifiutato", String(s));
  });
  // docs/spec/rapporto-intervento.md, т. 10 (F3 на Разбивача): повторът след загубен отговор получава 200 от
  // сървъра. 409 значи „потвърден с ДРУГИ подписи“, 422 — „друг отпечатък“ или „firma già usata“: подписът не е
  // минал и не бива да изчезне от телефона като „готово“.
  test("подпис: 2xx — готово; 409 и 422 — отказ, подписът остава при човека", () => {
    for (const [stato, atteso] of [
      [200, "fatto"],
      [409, "rifiutato"],
      [422, "rifiutato"],
      [410, "rifiutato"],
      [0, "riprova"],
    ] as const)
      assert.equal(esitoRisposta(stato), atteso, String(stato));
  });
});

describe("чакането между опитите", () => {
  test("расте двойно от 5 s и спира на 5 минути", () => {
    assert.equal(ATTESA_MIN_MS, 5_000);
    assert.equal(attesaDopo(0), ATTESA_MIN_MS);
    assert.equal(attesaDopo(1), 5_000);
    assert.equal(attesaDopo(2), 10_000);
    assert.equal(attesaDopo(3), 20_000);
    assert.equal(attesaDopo(50), ATTESA_MAX_MS);
    assert.equal(ATTESA_MAX_MS, 300_000);
  });
});

describe("какво се праща сега", () => {
  const ora = new Date("2026-12-01T10:05:00.000Z");
  test("само на влезлия потребител, по реда на записа, без отказаните", () => {
    const v = [
      voce({ chiave: "b", creataAt: "2026-12-01T10:02:00.000Z" }),
      voce({ chiave: "a", creataAt: "2026-12-01T10:01:00.000Z" }),
      voce({ chiave: "c", utenteId: "altro" }),
      voce({ chiave: "d", stato: "rifiutato" }),
      voce({ chiave: "e", prossimoTentativoAt: "2026-12-01T10:06:00.000Z" }),
      voce({ chiave: "f", prossimoTentativoAt: "2026-12-01T10:04:00.000Z" }),
    ];
    assert.deepEqual(
      daInviare(v, "u1", ora).map((x) => x.chiave),
      ["f", "a", "b"].sort((x, y) => {
        const t = (k: string) => v.find((z) => z.chiave === k)!.creataAt;
        return t(x).localeCompare(t(y));
      }),
    );
  });
  test("без влязъл потребител — нищо", () => {
    assert.deepEqual(daInviare([voce({})], null, ora), []);
  });
});

describe("le firme salvate prima di «Firma e conferma»", () => {
  test("senza impronta o senza la firma del tecnico: da rifare, con il motivo", () => {
    const base = {
      firmaCliente: "data:image/png;base64,x",
      firmatarioNome: "Anna",
      firmatarioRuolo: null,
    };
    assert.match(String(firmaDaRifare(base)), /Firma e conferma/);
    assert.ok(
      firmaDaRifare({ ...base, impronta: "a".repeat(64), firmaTecnico: "x" }),
    );
    assert.equal(
      firmaDaRifare({
        ...base,
        impronta: "a".repeat(64),
        firmaTecnico: "data:image/png;base64,y",
        firmaTecnicoNome: "Luca",
      }),
      null,
    );
  });
});
