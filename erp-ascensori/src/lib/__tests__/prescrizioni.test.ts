// Предписанията от проверката — docs/spec/prescrizioni.md, т. 1, 2, 4, 6, 7, 8.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  GIORNI_PREAVVISO,
  MIN_TESTO_PRESCRIZIONI,
  erroriPrescrizioni,
  generaOrdinePrescrizioni,
  prioritaOrdinePrescrizioni,
  oggettoOrdinePrescrizioni,
  descrizioneOrdinePrescrizioni,
  puoNuovoOrdine,
  giorniAllaScadenza,
  statoPrescrizioni,
  ETICHETTA_STATO_PRESCRIZIONI,
  sogliaAvvisoPrescrizioni,
  esitoSuperate,
  esitoDaOrdine,
  ordineEsegueLePrescrizioni,
} from "../prescrizioni";

const d = (s: string) => new Date(s);

describe("задължителните полета (т. 1)", () => {
  const base = { data: d("2026-03-01T00:00:00Z") };
  test("„con prescrizioni“ иска текст и срок", () => {
    assert.equal(MIN_TESTO_PRESCRIZIONI, 5);
    const senza = erroriPrescrizioni({ ...base, esito: "CON_PRESCRIZIONI" });
    assert.deepEqual(
      senza.map((e) => e.path),
      ["prescrizioni", "scadenzaPrescrizioni"],
    );
    assert.deepEqual(
      erroriPrescrizioni({
        ...base,
        esito: "CON_PRESCRIZIONI",
        prescrizioni: "  ok  ",
        scadenzaPrescrizioni: d("2026-04-01T00:00:00Z"),
      }).map((e) => e.path),
      ["prescrizioni"],
      "интервалите не се броят",
    );
    assert.deepEqual(
      erroriPrescrizioni({
        ...base,
        esito: "CON_PRESCRIZIONI",
        prescrizioni: "Ripristinare la luce di emergenza",
        scadenzaPrescrizioni: d("2026-04-01T00:00:00Z"),
      }),
      [],
    );
  });
  test("срокът не е преди проверката; в същия ден — може", () => {
    const e = erroriPrescrizioni({
      ...base,
      esito: "NEGATIVO",
      scadenzaPrescrizioni: d("2026-02-28T00:00:00Z"),
    });
    assert.deepEqual(
      e.map((x) => x.path),
      ["scadenzaPrescrizioni"],
    );
    assert.ok(e[0].message.length > 10);
    assert.deepEqual(
      erroriPrescrizioni({
        ...base,
        esito: "CON_PRESCRIZIONI",
        prescrizioni: "Sostituire la fune",
        scadenzaPrescrizioni: base.data,
      }),
      [],
    );
  });
  test("при „negativo“ и „positivo“ — по избор", () => {
    assert.deepEqual(erroriPrescrizioni({ ...base, esito: "NEGATIVO" }), []);
    assert.deepEqual(erroriPrescrizioni({ ...base, esito: "POSITIVO" }), []);
  });
});

describe("ординът (т. 2)", () => {
  test("ражда се при предписания с изход con prescrizioni или negativo", () => {
    assert.equal(generaOrdinePrescrizioni("CON_PRESCRIZIONI", "Fune"), true);
    assert.equal(generaOrdinePrescrizioni("NEGATIVO", "Sostituire fune"), true);
    assert.equal(generaOrdinePrescrizioni("NEGATIVO", null), false);
    assert.equal(generaOrdinePrescrizioni("NEGATIVO", "   "), false);
    assert.equal(generaOrdinePrescrizioni("POSITIVO", "Nota"), false);
  });
  test("приоритет: спряна уредба или срок до 15 дни → URGENTE", () => {
    assert.equal(GIORNI_PREAVVISO, 15);
    const oggi = d("2026-03-01T10:00:00Z");
    assert.equal(prioritaOrdinePrescrizioni("NEGATIVO", null, oggi), "URGENTE");
    assert.equal(
      prioritaOrdinePrescrizioni(
        "CON_PRESCRIZIONI",
        d("2026-03-16T00:00:00Z"),
        oggi,
      ),
      "URGENTE",
      "15-ият ден",
    );
    assert.equal(
      prioritaOrdinePrescrizioni(
        "CON_PRESCRIZIONI",
        d("2026-03-17T00:00:00Z"),
        oggi,
      ),
      "ORDINARIA",
      "16-ият ден",
    );
    assert.equal(
      prioritaOrdinePrescrizioni(
        "CON_PRESCRIZIONI",
        d("2026-01-01T00:00:00Z"),
        oggi,
      ),
      "URGENTE",
      "вписана със закъснение — срокът вече е минал",
    );
    assert.equal(
      prioritaOrdinePrescrizioni("CON_PRESCRIZIONI", null, oggi),
      "ORDINARIA",
    );
  });
  test("предмет и описание: дата по Рим, протокол, срок", () => {
    // 23:30 UTC на 31.01 е 1 февруари в Рим.
    assert.equal(
      oggettoOrdinePrescrizioni(d("2026-01-31T23:30:00Z"), "VP-2026-0442"),
      "Prescrizioni verifica del 01/02/2026 — verbale VP-2026-0442",
    );
    assert.equal(
      oggettoOrdinePrescrizioni(d("2026-03-01T00:00:00Z"), "  "),
      "Prescrizioni verifica del 01/03/2026",
    );
    assert.equal(
      descrizioneOrdinePrescrizioni(
        " Sostituire la fune.\nPulire il vano. ",
        d("2026-04-15T00:00:00Z"),
      ),
      "Sostituire la fune.\nPulire il vano.\n\nTermine indicato dall'organismo: 15/04/2026",
    );
    assert.equal(
      descrizioneOrdinePrescrizioni("Sostituire la fune", null),
      "Sostituire la fune",
    );
  });
});

describe("нов ордин на ръка (т. 4)", () => {
  test("само при отворени предписания без жив ордин", () => {
    assert.equal(puoNuovoOrdine({ risolte: false, statoOrdine: null }), true);
    assert.equal(
      puoNuovoOrdine({ risolte: false, statoOrdine: "ANNULLATO" }),
      true,
    );
    for (const s of ["BOZZA", "EMESSO", "IN_LAVORO", "COMPLETATO"])
      assert.equal(puoNuovoOrdine({ risolte: false, statoOrdine: s }), false);
    assert.equal(puoNuovoOrdine({ risolte: true, statoOrdine: null }), false);
  });
});

describe("приключване (т. 3, 6)", () => {
  test("само завършен или затворен ордин изпълнява; анулираният — не", () => {
    assert.equal(ordineEsegueLePrescrizioni("COMPLETATO"), true);
    assert.equal(ordineEsegueLePrescrizioni("CHIUSO"), true);
    for (const s of ["EMESSO", "IN_LAVORO", "SOSPESO", "ANNULLATO"])
      assert.equal(ordineEsegueLePrescrizioni(s), false, s);
  });
  test("причината казва откъде идва", () => {
    assert.equal(
      esitoDaOrdine("ODL-2026-0042", "COMPLETATO"),
      "Ordine ODL-2026-0042: Completato",
    );
    assert.equal(
      esitoSuperate(d("2026-11-30T23:30:00Z")),
      "Superate dalla verifica del 01/12/2026",
    );
  });
});

describe("състоянието (т. 7)", () => {
  test("дни по календара на Рим, не по 24-часови блокове", () => {
    // 22:30 UTC = 23:30 в Рим, същият ден като срока.
    assert.equal(
      giorniAllaScadenza(d("2026-03-10T00:00:00Z"), d("2026-03-10T22:30:00Z")),
      0,
    );
    // 23:30 UTC = 00:30 на следващия ден в Рим — вече просрочено.
    assert.equal(
      giorniAllaScadenza(d("2026-03-10T00:00:00Z"), d("2026-03-10T23:30:00Z")),
      -1,
    );
    // През смяната на часовото време (29.03.2026) денят е 23 часа.
    assert.equal(
      giorniAllaScadenza(d("2026-03-30T00:00:00Z"), d("2026-03-28T12:00:00Z")),
      2,
    );
  });
  test("изпълнени · просрочени · до 15 дни · отворени", () => {
    const oggi = d("2026-03-01T10:00:00Z");
    assert.equal(
      statoPrescrizioni(
        { scadenza: d("2025-01-01T00:00:00Z"), risolteAt: oggi },
        oggi,
      ),
      "RISOLTE",
    );
    assert.equal(
      statoPrescrizioni(
        { scadenza: d("2026-02-28T00:00:00Z"), risolteAt: null },
        oggi,
      ),
      "SCADUTE",
    );
    assert.equal(
      statoPrescrizioni(
        { scadenza: d("2026-03-16T00:00:00Z"), risolteAt: null },
        oggi,
      ),
      "IN_SCADENZA",
    );
    assert.equal(
      statoPrescrizioni(
        { scadenza: d("2026-03-17T00:00:00Z"), risolteAt: null },
        oggi,
      ),
      "APERTE",
    );
    assert.equal(
      statoPrescrizioni({ scadenza: null, risolteAt: null }, oggi),
      "APERTE",
    );
    for (const v of Object.values(ETICHETTA_STATO_PRESCRIZIONI))
      assert.ok(v.length > 3);
  });
});

describe("известието (т. 8)", () => {
  test("един праг: последните 15 дни или изтекъл, никога и двата", () => {
    const oggi = d("2026-03-01T10:00:00Z");
    assert.equal(
      sogliaAvvisoPrescrizioni(d("2026-03-17T00:00:00Z"), oggi),
      null,
    );
    assert.equal(
      sogliaAvvisoPrescrizioni(d("2026-03-16T00:00:00Z"), oggi),
      "15",
    );
    assert.equal(
      sogliaAvvisoPrescrizioni(d("2026-03-01T00:00:00Z"), oggi),
      "15",
      "денят на срока още не е просрочие",
    );
    assert.equal(
      sogliaAvvisoPrescrizioni(d("2026-02-28T00:00:00Z"), oggi),
      "scadute",
    );
  });
});

describe("границата „просрочено“ за базата", () => {
  test("полунощ по Рим като момент в UTC, и през смяната на часа", async () => {
    const { mezzanotteRoma } = await import("../prescrizioni");
    // Зимно време: полунощ в Рим = 23:00 UTC предишния ден.
    assert.equal(
      mezzanotteRoma(d("2026-03-10T15:00:00Z")).toISOString(),
      "2026-03-09T23:00:00.000Z",
    );
    // Лятно време: 22:00 UTC.
    assert.equal(
      mezzanotteRoma(d("2026-07-01T05:00:00Z")).toISOString(),
      "2026-06-30T22:00:00.000Z",
    );
    // 23:30 UTC на 10.03 е вече 11.03 в Рим.
    assert.equal(
      mezzanotteRoma(d("2026-03-10T23:30:00Z")).toISOString(),
      "2026-03-10T23:00:00.000Z",
    );
    // Срок „10.03“ (записан 00:00 UTC) не е просрочен на 10.03 в Рим, а на
    // 11.03 — е: точно правилото на statoPrescrizioni.
    const scad = d("2026-03-10T00:00:00Z");
    assert.equal(scad < mezzanotteRoma(d("2026-03-10T22:30:00Z")), false);
    assert.equal(scad < mezzanotteRoma(d("2026-03-10T23:30:00Z")), true);
  });
});

describe("писмото за предписанията", () => {
  test("матрикола, срок, връзка — без текста и без адреса; ключът носи срока", async () => {
    const { modelloPrescrizioni } = await import("../notifiche/modelli");
    const v = {
      verificaId: "v1",
      matricola: "MI-2024-0158",
      scadenza: d("2026-04-15T00:00:00Z"),
      impiantoId: "i1",
      appUrl: "https://erp.example",
    };
    const m = modelloPrescrizioni({ ...v, soglia: "15" });
    assert.equal(m.tipo, "PRESCRIZIONI");
    assert.equal(m.chiave, "prescrizioni:v1:2026-04-15:15");
    assert.match(m.oggetto, /in scadenza.*MI-2024-0158/);
    assert.match(m.corpo, /15\/04\/2026/);
    assert.match(m.corpo, /https:\/\/erp\.example\/prescrizioni/);
    const s = modelloPrescrizioni({ ...v, soglia: "scadute" });
    assert.equal(s.chiave, "prescrizioni:v1:2026-04-15:scadute");
    assert.match(s.oggetto, /scadute.*MI-2024-0158/);
    assert.notEqual(s.corpo, m.corpo);
  });
});
