// Подготовка за периодичната проверка — docs/spec/verifica-periodica.md.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  CONTROLLI_ART15,
  GIORNI_ORIZZONTE,
  MESI_SEMESTRALE,
  vociPreparazione,
  prontezza,
  dataAssistenzaPredefinita,
  type DatiPreparazione,
} from "../preparazione-verifica";

const d = (s: string) => new Date(s);
const OGGI = d("2026-12-01T10:00:00Z");

const tuttiSi = Object.fromEntries(CONTROLLI_ART15.map((c) => [c.campo, true]));

/** Импиант, готов за проверката; всеки тест разваля по едно нещо. */
const pronto = (x: Partial<DatiPreparazione> = {}): DatiPreparazione => ({
  prossimaVerifica: d("2027-01-15T00:00:00Z"),
  conformita: [],
  ultimaVerifica: {
    data: d("2025-01-15T00:00:00Z"),
    conVerbale: true,
    prescrizioniAperte: 0,
  },
  ultimaSemestrale: { data: d("2026-10-01T08:00:00Z"), controlli: tuttiSi },
  assistenza: {
    numero: "ODL-2026-0042",
    dataInizio: d("2027-01-15T08:00:00Z"),
  },
  ...x,
});

const voce = (dati: DatiPreparazione, chiave: string) => {
  const v = vociPreparazione(dati, OGGI).find((x) => x.chiave === chiave);
  assert.ok(v, chiave);
  return v;
};

describe("константите", () => {
  test("90 дни напред, 6 месеца, петте контрола по чл. 15, ал. 4", () => {
    assert.equal(GIORNI_ORIZZONTE, 90);
    assert.equal(MESI_SEMESTRALE, 6);
    assert.deepEqual(
      CONTROLLI_ART15.map((c) => c.campo),
      [
        "vParacadute",
        "vLimitatoreVelocita",
        "vFuni",
        "vIsolamentoElettrico",
        "vMessaTerra",
      ],
    );
    for (const c of CONTROLLI_ART15) assert.ok(c.etichetta.length > 3);
  });
});

describe("шестте точки", () => {
  test("готов импиант: всичко OK, с разпоредба и обяснение", () => {
    const voci = vociPreparazione(pronto(), OGGI);
    assert.deepEqual(
      voci.map((v) => v.chiave),
      ["data", "dati", "verbale", "prescrizioni", "semestrale", "assistenza"],
    );
    for (const v of voci) {
      assert.equal(v.esito, "OK", v.chiave);
      assert.ok(v.titolo.length > 3 && v.riferimento.startsWith("art."));
      assert.ok(v.dettaglio.length > 3, v.chiave);
    }
    assert.match(voce(pronto(), "data").dettaglio, /fra 45 giorni/);
    assert.match(voce(pronto(), "assistenza").dettaglio, /ODL-2026-0042/);
    assert.deepEqual(prontezza(voci), { ok: 6, totale: 6, pronto: true });
  });

  test("датата: без дата — внимание; минала — липсва", () => {
    assert.equal(
      voce(pronto({ prossimaVerifica: null }), "data").esito,
      "ATTENZIONE",
    );
    const scaduta = voce(
      pronto({ prossimaVerifica: d("2026-11-20T00:00:00Z") }),
      "data",
    );
    assert.equal(scaduta.esito, "MANCA");
    assert.match(scaduta.dettaglio, /20\/11\/2026/);
    const oggi = voce(
      pronto({ prossimaVerifica: d("2026-12-01T08:00:00Z") }),
      "data",
    );
    assert.deepEqual([oggi.esito, oggi.dettaglio], ["OK", "Prevista oggi"]);
  });

  test("данните: първият проблем от проверката за съответствие", () => {
    const v = voce(
      pronto({ conformita: ["Manca il Comune.", "Altro problema."] }),
      "dati",
    );
    assert.equal(v.esito, "MANCA");
    assert.match(v.dettaglio, /Manca il Comune/);
    assert.match(v.dettaglio, /\+1/);
  });

  test("протоколът и предписанията — от предишната проверка", () => {
    const senza = pronto({ ultimaVerifica: null });
    assert.equal(voce(senza, "verbale").esito, "ATTENZIONE");
    assert.equal(voce(senza, "prescrizioni").esito, "ATTENZIONE");
    const nonAllegato = pronto({
      ultimaVerifica: {
        data: d("2025-01-15T00:00:00Z"),
        conVerbale: false,
        prescrizioniAperte: 2,
      },
    });
    assert.equal(voce(nonAllegato, "verbale").esito, "MANCA");
    const p = voce(nonAllegato, "prescrizioni");
    assert.equal(p.esito, "MANCA");
    assert.match(p.dettaglio, /2 prescrizioni/);
  });

  test("товарният асансьор: проверките на поддържащия са на 12 месеца (чл. 15, ал. 4)", () => {
    // 9 месеца преди проверката: за асансьор е стара, за товарен — не.
    const nove = {
      ultimaSemestrale: {
        data: d("2026-04-15T00:00:00Z"),
        controlli: tuttiSi,
      },
    };
    assert.equal(voce(pronto(nove), "semestrale").esito, "ATTENZIONE");
    const m = voce(
      pronto({ ...nove, tipoImpianto: "MONTACARICHI" }),
      "semestrale",
    );
    assert.equal(m.esito, "OK");
    assert.equal(m.titolo, "Controlli annuali");
    // Граница: точно 12 месеца — още OK; ден повече — внимание.
    assert.equal(
      voce(
        pronto({
          tipoImpianto: "MONTACARICHI",
          ultimaSemestrale: {
            data: d("2026-01-15T00:00:00Z"),
            controlli: tuttiSi,
          },
        }),
        "semestrale",
      ).esito,
      "OK",
    );
    const vecchio = voce(
      pronto({
        tipoImpianto: "MONTACARICHI",
        ultimaSemestrale: {
          data: d("2026-01-14T00:00:00Z"),
          controlli: tuttiSi,
        },
      }),
      "semestrale",
    );
    assert.equal(vecchio.esito, "ATTENZIONE");
    assert.match(vecchio.dettaglio, /oltre 12 mesi/);
  });

  test("6-месечните: липсва · стара · аномалия · незаписан контрол", () => {
    assert.equal(
      voce(pronto({ ultimaSemestrale: null }), "semestrale").esito,
      "MANCA",
    );
    // Граница: точно 6 месеца преди датата на проверката — още OK.
    assert.equal(
      voce(
        pronto({
          ultimaSemestrale: {
            data: d("2026-07-15T00:00:00Z"),
            controlli: tuttiSi,
          },
        }),
        "semestrale",
      ).esito,
      "OK",
    );
    assert.equal(
      voce(
        pronto({
          ultimaSemestrale: {
            data: d("2026-07-14T00:00:00Z"),
            controlli: tuttiSi,
          },
        }),
        "semestrale",
      ).esito,
      "ATTENZIONE",
    );
    // Без дата на проверката — към днес.
    assert.equal(
      voce(
        pronto({
          prossimaVerifica: null,
          ultimaSemestrale: {
            data: d("2026-05-15T00:00:00Z"),
            controlli: tuttiSi,
          },
        }),
        "semestrale",
      ).esito,
      "ATTENZIONE",
    );
    const anomalia = voce(
      pronto({
        ultimaSemestrale: {
          data: d("2026-10-01T00:00:00Z"),
          controlli: { ...tuttiSi, vParacadute: false, vFuni: null },
        },
      }),
      "semestrale",
    );
    assert.equal(anomalia.esito, "MANCA", "аномалията тежи повече");
    assert.match(anomalia.dettaglio, /paracadute/i);
    const vuoto = voce(
      pronto({
        ultimaSemestrale: {
          data: d("2026-10-01T00:00:00Z"),
          controlli: { ...tuttiSi, vMessaTerra: null },
        },
      }),
      "semestrale",
    );
    assert.equal(vuoto.esito, "ATTENZIONE");
    assert.match(vuoto.dettaglio, /messa a terra/i);
  });

  test("техникът за деня: без ордин — липсва", () => {
    const v = voce(pronto({ assistenza: null }), "assistenza");
    assert.equal(v.esito, "MANCA");
    assert.deepEqual(
      prontezza(vociPreparazione(pronto({ assistenza: null }), OGGI)),
      { ok: 5, totale: 6, pronto: false },
    );
    // „Внимание“ не прави импианта неготов.
    assert.equal(
      prontezza(vociPreparazione(pronto({ prossimaVerifica: null }), OGGI))
        .pronto,
      true,
    );
  });
});

describe("датата на техника по подразбиране", () => {
  test("денят на проверката; без дата или в миналото — след седмица", () => {
    assert.equal(
      dataAssistenzaPredefinita(d("2027-01-15T00:00:00Z"), OGGI).toISOString(),
      "2027-01-15T00:00:00.000Z",
    );
    const fra7 = new Date(OGGI.getTime() + 7 * 86_400_000).toISOString();
    assert.equal(dataAssistenzaPredefinita(null, OGGI).toISOString(), fra7);
    assert.equal(
      dataAssistenzaPredefinita(d("2026-11-01T00:00:00Z"), OGGI).toISOString(),
      fra7,
    );
  });
});
