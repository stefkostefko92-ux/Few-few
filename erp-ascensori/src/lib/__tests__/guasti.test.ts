// Ранно предупреждение за чести повреди — docs/spec/guasti-ricorrenti.md.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  GIORNI_FINESTRA,
  SOGLIA_ATTENZIONE,
  SOGLIA_CRITICO,
  SOGLIA_PERSONE_CRITICO,
  eventiDaChiamate,
  eventiDaRapportini,
  livelloGuasti,
  analizzaGuasti,
  spiegazioneGuasti,
  ETICHETTA_LIVELLO,
  type EventoGuasto,
} from "../guasti";

const d = (s: string) => new Date(s);
const OGGI = d("2026-12-01T10:00:00Z");
const giorniFa = (n: number) => new Date(OGGI.getTime() - n * 86_400_000);

describe("кое е повреда", () => {
  test("повиквания: трите вида повреда, без ALTRO и без анулираните", () => {
    const e = eventiDaChiamate([
      {
        impiantoId: "i1",
        ricevutaAt: giorniFa(1),
        tipo: "PERSONA_BLOCCATA",
        stato: "CHIUSA",
        numero: "CH-1",
      },
      {
        impiantoId: "i1",
        ricevutaAt: giorniFa(2),
        tipo: "GUASTO_FERMO",
        stato: "NUOVA",
        numero: "CH-2",
      },
      {
        impiantoId: "i1",
        ricevutaAt: giorniFa(3),
        tipo: "GUASTO_IN_SERVIZIO",
        stato: "IN_GESTIONE",
        numero: "CH-3",
      },
      {
        impiantoId: "i1",
        ricevutaAt: giorniFa(4),
        tipo: "ALTRO",
        stato: "NUOVA",
        numero: "CH-4",
      },
      {
        impiantoId: "i1",
        ricevutaAt: giorniFa(5),
        tipo: "GUASTO_FERMO",
        stato: "ANNULLATA",
        numero: "CH-5",
      },
      {
        impiantoId: null,
        ricevutaAt: giorniFa(6),
        tipo: "GUASTO_FERMO",
        stato: "NUOVA",
        numero: "CH-6",
      },
    ]);
    assert.deepEqual(
      e.map((x) => x.riferimento),
      ["CH-1", "CH-2", "CH-3"],
    );
    assert.deepEqual(
      e.map((x) => x.personaBloccata),
      [true, false, false],
    );
  });

  test("рапорти: ремонт, спешност, освобождаване — веднъж на ордин, без ордините от повикване", () => {
    const e = eventiDaRapportini(
      [
        {
          impiantoId: "i1",
          dataOra: giorniFa(10),
          tipoIntervento: "RIPARAZIONE",
          ordineLavoroId: "o1",
          numeroOrdine: "ODL-1",
        },
        // Втори рапорт по същия ордин — същата повреда.
        {
          impiantoId: "i1",
          dataOra: giorniFa(12),
          tipoIntervento: "RIPARAZIONE",
          ordineLavoroId: "o1",
          numeroOrdine: "ODL-1",
        },
        {
          impiantoId: "i1",
          dataOra: giorniFa(20),
          tipoIntervento: "SOCCORSO",
          ordineLavoroId: "o2",
          numeroOrdine: "ODL-2",
        },
        // Ордин от повикване — повикването вече е броено.
        {
          impiantoId: "i1",
          dataOra: giorniFa(30),
          tipoIntervento: "EMERGENZA",
          ordineLavoroId: "o3",
          numeroOrdine: "ODL-3",
        },
        {
          impiantoId: "i1",
          dataOra: giorniFa(40),
          tipoIntervento: "MANUTENZIONE_ORDINARIA",
          ordineLavoroId: "o4",
          numeroOrdine: "ODL-4",
        },
        {
          impiantoId: "i1",
          dataOra: giorniFa(41),
          tipoIntervento: "VERIFICA_SEMESTRALE",
          ordineLavoroId: "o5",
          numeroOrdine: "ODL-5",
        },
        {
          impiantoId: null,
          dataOra: giorniFa(42),
          tipoIntervento: "RIPARAZIONE",
          ordineLavoroId: "o6",
          numeroOrdine: "ODL-6",
        },
      ],
      new Set(["o3"]),
    );
    assert.deepEqual(
      e.map((x) => [x.riferimento, x.quando.getTime()]),
      [
        ["ODL-1", giorniFa(12).getTime()],
        ["ODL-2", giorniFa(20).getTime()],
      ],
      "първият рапорт е моментът на повредата",
    );
    assert.equal(
      e.find((x) => x.riferimento === "ODL-2")?.personaBloccata,
      true,
      "освобождаване = затворен човек",
    );
  });
});

describe("нивото", () => {
  test("прагове: 3 → внимание, 5 → критично, 2 затворени хора → критично", () => {
    assert.equal(GIORNI_FINESTRA, 90);
    assert.equal(SOGLIA_ATTENZIONE, 3);
    assert.equal(SOGLIA_CRITICO, 5);
    assert.equal(SOGLIA_PERSONE_CRITICO, 2);
    assert.equal(livelloGuasti(2, 1), null);
    assert.equal(livelloGuasti(3, 0), "ATTENZIONE");
    assert.equal(livelloGuasti(4, 1), "ATTENZIONE");
    assert.equal(livelloGuasti(5, 0), "CRITICO");
    assert.equal(livelloGuasti(2, 2), "CRITICO");
    for (const v of Object.values(ETICHETTA_LIVELLO)) assert.ok(v.length > 3);
  });
});

const ev = (
  impiantoId: string,
  giorni: number,
  persona = false,
  rif = `R${giorni}`,
): EventoGuasto => ({
  impiantoId,
  quando: giorniFa(giorni),
  tipo: persona ? "PERSONA_BLOCCATA" : "GUASTO_FERMO",
  personaBloccata: persona,
  riferimento: rif,
});

describe("анализът", () => {
  test("прозорецът: 90-ият ден вътре, 91-ият — вън", () => {
    const s = analizzaGuasti(
      [ev("i1", 1), ev("i1", 50), ev("i1", 90), ev("i1", 91)],
      OGGI,
    );
    assert.equal(s.length, 1);
    assert.equal(s[0].guasti, 3);
    assert.deepEqual(
      s[0].eventi.map((e) => e.riferimento),
      ["R1", "R50", "R90"],
      "най-новото първо",
    );
  });
  test("подредба: критичните, после по брой, после по последната повреда", () => {
    const s = analizzaGuasti(
      [
        // i1: 3, последна преди 5 дни
        ev("i1", 5),
        ev("i1", 6),
        ev("i1", 7),
        // i2: 4
        ev("i2", 30),
        ev("i2", 31),
        ev("i2", 32),
        ev("i2", 33),
        // i3: 2 затворени хора → критично
        ev("i3", 60, true),
        ev("i3", 61, true),
        // i4: 3, последна вчера
        ev("i4", 1),
        ev("i4", 70),
        ev("i4", 71),
        // i5: 2 — без ниво
        ev("i5", 1),
        ev("i5", 2),
      ],
      OGGI,
    );
    assert.deepEqual(
      s.map((x) => [x.impiantoId, x.livello]),
      [
        ["i3", "CRITICO"],
        ["i2", "ATTENZIONE"],
        ["i4", "ATTENZIONE"],
        ["i1", "ATTENZIONE"],
      ],
    );
    assert.equal(s[0].persone, 2);
  });
  test("обяснението е в числа, не само в цвят", () => {
    const [s] = analizzaGuasti(
      [ev("i1", 3, true), ev("i1", 10), ev("i1", 20), ev("i1", 40)],
      OGGI,
    );
    assert.equal(
      spiegazioneGuasti(s),
      "4 guasti in 90 giorni, 1 con persone bloccate; ultimo il 28/11/2026",
    );
    const [t] = analizzaGuasti([ev("i2", 1), ev("i2", 2), ev("i2", 3)], OGGI);
    assert.equal(
      spiegazioneGuasti(t),
      "3 guasti in 90 giorni; ultimo il 30/11/2026",
    );
  });
});
