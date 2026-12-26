// Правилата на повикванията и дежурствата — спецификацията е в
// docs/spec/chiamate.md (т. 1–4 и публичният статус). Всичко тук е чисто.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  TIPI_CHIAMATA,
  CANALI_CHIAMATA,
  STATI_CHIAMATA,
  prioritaPerTipo,
  transizioneChiamataAmmessa,
  validaTurno,
  turnoSovrapposto,
  reperibileAl,
  inOrarioLavoro,
  suggerisciTecnico,
  statoPubblico,
  segnalazioneDaUnire,
  ETICHETTA_STATO_PUBBLICO,
  generaCodicePubblico,
  chiaviLimiteSegnalazione,
  chiamataDaChiudere,
  datiChiamanteDaCancellare,
  limiteDatiChiamante,
  MESI_CONSERVAZIONE_CHIAMANTE,
  MAX_GIORNI_TURNO,
  LIMITI_SEGNALAZIONE,
} from "../chiamate";
import {
  STATO_LABEL,
  TIPO_CHIAMATA_LABEL,
  CANALE_CHIAMATA_LABEL,
} from "../enum-labels";

const d = (s: string) => new Date(s);

describe("приоритет по вид (т. 1)", () => {
  test("блокиран човек е спешност, спряна уредба — бърза", () => {
    assert.equal(prioritaPerTipo("PERSONA_BLOCCATA"), "EMERGENZA");
    assert.equal(prioritaPerTipo("GUASTO_FERMO"), "URGENTE");
    assert.equal(prioritaPerTipo("GUASTO_IN_SERVIZIO"), "ORDINARIA");
    assert.equal(prioritaPerTipo("ALTRO"), "ORDINARIA");
  });
  test("всеки вид има приоритет (нов вид без правило пада тук)", () => {
    for (const t of TIPI_CHIAMATA) assert.ok(prioritaPerTipo(t));
    assert.ok(CANALI_CHIAMATA.includes("QR"));
  });
});

describe("преходи (т. 2)", () => {
  test("от нова — накъдето и да е, освен обратно", () => {
    assert.ok(transizioneChiamataAmmessa("NUOVA", "IN_GESTIONE"));
    assert.ok(transizioneChiamataAmmessa("NUOVA", "CHIUSA"));
    assert.ok(transizioneChiamataAmmessa("NUOVA", "ANNULLATA"));
    assert.ok(transizioneChiamataAmmessa("IN_GESTIONE", "CHIUSA"));
  });
  test("в обработка не се анулира; финалните не мърдат", () => {
    assert.equal(transizioneChiamataAmmessa("IN_GESTIONE", "ANNULLATA"), false);
    assert.equal(transizioneChiamataAmmessa("IN_GESTIONE", "NUOVA"), false);
    for (const da of ["CHIUSA", "ANNULLATA"] as const)
      for (const a of STATI_CHIAMATA)
        assert.equal(transizioneChiamataAmmessa(da, a), false, `${da}→${a}`);
  });
});

describe("смени на дежурство (т. 3)", () => {
  test("краят е след началото, най-много 14 дни", () => {
    assert.equal(
      validaTurno({
        inizio: d("2026-12-01T18:00Z"),
        fine: d("2026-12-02T08:00Z"),
      }),
      null,
    );
    assert.match(
      validaTurno({
        inizio: d("2026-12-02T08:00Z"),
        fine: d("2026-12-02T08:00Z"),
      })!,
      /successiva/,
    );
    const troppo = new Date(
      d("2026-12-01T00:00Z").getTime() + (MAX_GIORNI_TURNO * 24 + 1) * 3600e3,
    );
    assert.match(
      validaTurno({ inizio: d("2026-12-01T00:00Z"), fine: troppo })!,
      /14 giorni/,
    );
  });

  const esistenti = [
    {
      id: "a",
      dipendenteId: "t1",
      inizio: d("2026-12-01T18:00Z"),
      fine: d("2026-12-02T08:00Z"),
    },
  ];
  test("ръб до ръб НЕ е застъпване (полуотворени интервали)", () => {
    assert.equal(
      turnoSovrapposto(
        { inizio: d("2026-12-02T08:00Z"), fine: d("2026-12-02T18:00Z") },
        esistenti,
      ),
      null,
    );
    assert.equal(
      turnoSovrapposto(
        { inizio: d("2026-12-01T08:00Z"), fine: d("2026-12-01T18:00Z") },
        esistenti,
      ),
      null,
    );
  });
  test("частично и пълно застъпване се хващат", () => {
    assert.equal(
      turnoSovrapposto(
        { inizio: d("2026-12-02T07:00Z"), fine: d("2026-12-02T09:00Z") },
        esistenti,
      )?.id,
      "a",
    );
    assert.equal(
      turnoSovrapposto(
        { inizio: d("2026-12-01T00:00Z"), fine: d("2026-12-03T00:00Z") },
        esistenti,
      )?.id,
      "a",
    );
  });
  test("при промяна смяната не се сблъсква сама със себе си", () => {
    assert.equal(
      turnoSovrapposto(
        {
          id: "a",
          inizio: d("2026-12-01T19:00Z"),
          fine: d("2026-12-02T08:00Z"),
        },
        esistenti,
      ),
      null,
    );
  });
  test("дежурен в момента — смяната, която покрива момента", () => {
    assert.equal(reperibileAl(esistenti, d("2026-12-01T18:00Z")), "t1");
    assert.equal(reperibileAl(esistenti, d("2026-12-02T07:59Z")), "t1");
    assert.equal(reperibileAl(esistenti, d("2026-12-02T08:00Z")), null);
    assert.equal(reperibileAl([], d("2026-12-02T08:00Z")), null);
  });
});

describe("работно време в Рим (т. 4)", () => {
  test("границите 08:00 и 18:00 са местно време, не UTC", () => {
    // Декември: Рим = UTC+1.
    assert.equal(inOrarioLavoro(d("2026-12-01T06:59Z")), false); // 07:59
    assert.equal(inOrarioLavoro(d("2026-12-01T07:00Z")), true); // 08:00
    assert.equal(inOrarioLavoro(d("2026-12-01T16:59Z")), true); // 17:59
    assert.equal(inOrarioLavoro(d("2026-12-01T17:00Z")), false); // 18:00
  });
  test("лятното часово време мести границата с час", () => {
    // Юли: Рим = UTC+2 → 08:00 местно е 06:00Z.
    assert.equal(inOrarioLavoro(d("2026-07-01T06:00Z")), true);
    assert.equal(inOrarioLavoro(d("2026-07-01T05:59Z")), false);
  });
  test("събота и неделя са извън работно време", () => {
    assert.equal(inOrarioLavoro(d("2026-12-05T10:00Z")), false); // събота
    assert.equal(inOrarioLavoro(d("2026-12-06T10:00Z")), false); // неделя
  });
});

describe("предложение за техник (т. 4)", () => {
  const giorno = d("2026-12-01T10:00Z"); // вторник, 11:00 в Рим
  const notte = d("2026-12-01T22:00Z");
  test("в работно време — назначеният на импианта", () => {
    assert.deepEqual(
      suggerisciTecnico({
        tipo: "GUASTO_FERMO",
        ora: giorno,
        reperibile: "r",
        assegnati: ["a"],
      }),
      { dipendenteId: "a", motivo: "assegnato" },
    );
  });
  test("нощем — дежурният", () => {
    assert.deepEqual(
      suggerisciTecnico({
        tipo: "GUASTO_FERMO",
        ora: notte,
        reperibile: "r",
        assegnati: ["a"],
      }),
      { dipendenteId: "r", motivo: "reperibile" },
    );
  });
  test("блокиран човек — дежурният и посред бял ден", () => {
    assert.deepEqual(
      suggerisciTecnico({
        tipo: "PERSONA_BLOCCATA",
        ora: giorno,
        reperibile: "r",
        assegnati: ["a"],
      }),
      { dipendenteId: "r", motivo: "reperibile" },
    );
  });
  test("резервите: без дежурен — назначеният; без назначен — дежурният", () => {
    assert.deepEqual(
      suggerisciTecnico({
        tipo: "PERSONA_BLOCCATA",
        ora: notte,
        reperibile: null,
        assegnati: ["a"],
      }),
      { dipendenteId: "a", motivo: "assegnato" },
    );
    assert.deepEqual(
      suggerisciTecnico({
        tipo: "ALTRO",
        ora: giorno,
        reperibile: "r",
        assegnati: [],
      }),
      { dipendenteId: "r", motivo: "reperibile" },
    );
    assert.equal(
      suggerisciTecnico({
        tipo: "ALTRO",
        ora: giorno,
        reperibile: null,
        assegnati: [],
      }),
      null,
    );
  });
});

describe("публичният статус", () => {
  test("етапите, които живущият вижда", () => {
    assert.equal(statoPubblico("NUOVA"), "RICEVUTA");
    assert.equal(statoPubblico("IN_GESTIONE", "EMESSO"), "ORGANIZZATO");
    assert.equal(statoPubblico("CHIUSA", "COMPLETATO"), "RISOLTA");
    assert.equal(statoPubblico("CHIUSA", "CHIUSO"), "RISOLTA");
    assert.equal(statoPubblico("CHIUSA", null), "CHIUSA_SENZA_INTERVENTO");
    assert.equal(statoPubblico("ANNULLATA"), "CHIUSA_SENZA_INTERVENTO");
    for (const v of Object.values(ETICHETTA_STATO_PUBBLICO))
      assert.ok(v.length > 3);
  });
  test("„Risolta“ само след свършена работа, никога по ръчно затваряне", () => {
    // Преглед на Кодаджията, PR #570: затворено повикване с анулиран или
    // незавършен ордин се показваше на живущия като „Risolta“.
    assert.equal(
      statoPubblico("CHIUSA", "ANNULLATO"),
      "CHIUSA_SENZA_INTERVENTO",
    );
    assert.equal(
      statoPubblico("IN_GESTIONE", "ANNULLATO"),
      "CHIUSA_SENZA_INTERVENTO",
    );
    // Затворено на телефона, а техникът още работи — работата е организирана.
    for (const o of ["EMESSO", "CONFERMATO", "IN_LAVORO", "SOSPESO"])
      assert.equal(statoPubblico("CHIUSA", o), "ORGANIZZATO", o);
    assert.equal(statoPubblico("IN_GESTIONE", null), "ORGANIZZATO");
  });
  test("кодът е 128 бита, за адрес — без знаци за екраниране", () => {
    const a = generaCodicePubblico();
    const b = generaCodicePubblico();
    assert.match(a, /^[A-Za-z0-9_-]{22}$/);
    assert.notEqual(a, b);
  });
  test("лимитите са по IP и по импиант", () => {
    assert.equal(LIMITI_SEGNALAZIONE.perIp, 5);
    assert.equal(LIMITI_SEGNALAZIONE.perImpianto, 10);
    assert.equal(LIMITI_SEGNALAZIONE.finestraMs, 3600_000);
  });
  test("над квотата: към отворен сигнал със същата или по-висока спешност, никога надолу", () => {
    // Преглед на Кодаджията, PR #570: десет „rumore in cabina“ поглъщаха
    // следващия сигнал за затворен човек — без запис и без известие.
    const aperte = [
      { id: "a", tipo: "ALTRO" },
      { id: "b", tipo: "GUASTO_FERMO" },
    ] as const;
    assert.equal(segnalazioneDaUnire("ALTRO", aperte)?.id, "a");
    assert.equal(segnalazioneDaUnire("GUASTO_IN_SERVIZIO", aperte)?.id, "a");
    assert.equal(segnalazioneDaUnire("GUASTO_FERMO", aperte)?.id, "b");
    // По-спешен от всички отворени → null: записва се въпреки квотата.
    assert.equal(segnalazioneDaUnire("PERSONA_BLOCCATA", aperte), null);
    assert.equal(segnalazioneDaUnire("ALTRO", []), null);
    // Вторият сигнал за затворен човек отива при първия, не прави нов.
    const conPersona = [
      { id: "c", tipo: "PERSONA_BLOCCATA" as const },
      ...aperte,
    ];
    assert.equal(segnalazioneDaUnire("PERSONA_BLOCCATA", conPersona)?.id, "c");
    assert.equal(segnalazioneDaUnire("GUASTO_FERMO", conPersona)?.id, "c");
  });
  test("без надеждно IP — общ таван, не 5 на час за цялата инсталация", () => {
    // Източникът е ПЪРВИ: отказан източник не бива да харчи квотата на
    // асансьора (преглед на Кодаджията, PR #570).
    assert.deepEqual(chiaviLimiteSegnalazione("diretto", "i1"), [
      ["segn:globale", 100],
      ["segn:imp:i1", 10],
    ]);
    assert.deepEqual(chiaviLimiteSegnalazione("203.0.113.7", "i1"), [
      ["segn:ip:203.0.113.7", 5],
      ["segn:imp:i1", 10],
    ]);
    // Непозната матрикола: само броячът на източника.
    assert.deepEqual(chiaviLimiteSegnalazione("diretto", null), [
      ["segn:globale", 100],
    ]);
  });
});

describe("затваряне от ордина (т. 6) и срок за данните на подаващия", () => {
  test("завършен, затворен или анулиран ордин затваря повикването", () => {
    assert.equal(chiamataDaChiudere("COMPLETATO"), true);
    assert.equal(chiamataDaChiudere("CHIUSO"), true);
    // Анулиран ордин: повикването иначе висеше „организирано“ завинаги — от
    // IN_GESTIONE няма друг път освен ръчното затваряне (преглед на #570).
    assert.equal(chiamataDaChiudere("ANNULLATO"), true);
    for (const s of ["BOZZA", "EMESSO", "CONFERMATO", "IN_LAVORO", "SOSPESO"])
      assert.equal(chiamataDaChiudere(s), false, s);
  });
  test("име и телефон падат 12 месеца след затварянето", () => {
    assert.equal(MESI_CONSERVAZIONE_CHIAMANTE, 12);
    const ora = d("2026-12-01T00:00Z");
    assert.equal(datiChiamanteDaCancellare(d("2025-11-30T00:00Z"), ora), true);
    assert.equal(datiChiamanteDaCancellare(d("2025-12-02T00:00Z"), ora), false);
    assert.equal(datiChiamanteDaCancellare(null, ora), false);
    assert.equal(
      limiteDatiChiamante(ora).toISOString(),
      "2025-12-01T00:00:00.000Z",
    );
  });
});

describe("етикети", () => {
  test("всеки вид, канал и състояние има италиански етикет", () => {
    for (const t of TIPI_CHIAMATA) assert.ok(TIPO_CHIAMATA_LABEL[t], t);
    for (const c of CANALI_CHIAMATA) assert.ok(CANALE_CHIAMATA_LABEL[c], c);
    for (const s of STATI_CHIAMATA) assert.ok(STATO_LABEL[s], s);
  });
});

describe("писмата за повикванията", () => {
  test("офисът: номер, матрикола, вид, връзка — без данните на подаващия", async () => {
    const { modelloChiamataNuova } = await import("../notifiche/modelli");
    const m = modelloChiamataNuova({
      chiamataId: "c1",
      numero: "CH-2026-0007",
      matricola: "MI-2024-0158",
      tipo: "Impianto fermo",
      appUrl: "https://erp.example",
    });
    assert.equal(m.tipo, "CHIAMATA_NUOVA");
    assert.equal(m.chiave, "chiamata-nuova:c1");
    assert.match(m.oggetto, /CH-2026-0007.*MI-2024-0158/);
    assert.match(m.corpo, /https:\/\/erp\.example\/chiamate/);
    assert.doesNotMatch(m.corpo, /\+39|telefono/i);
  });
  test("техникът: ордин и импиант; без импиант — без празен ред", async () => {
    const { modelloChiamataAssegnata } = await import("../notifiche/modelli");
    const m = modelloChiamataAssegnata({
      ordineId: "o1",
      numeroOrdine: "ODL-2026-0012",
      matricola: "MI-2024-0158",
      tipo: "Persona bloccata in cabina",
      appUrl: "https://erp.example",
    });
    assert.equal(m.chiave, "chiamata-assegnata:o1");
    assert.match(m.oggetto, /ODL-2026-0012 — impianto MI-2024-0158/);
    assert.match(m.corpo, /\/ordini\/o1/);
    const senza = modelloChiamataAssegnata({
      ...{
        ordineId: "o2",
        numeroOrdine: "ODL-2026-0013",
        tipo: "Altro",
        appUrl: "",
      },
      matricola: null,
    });
    assert.equal(senza.oggetto, "Intervento ODL-2026-0013");
    assert.doesNotMatch(senza.corpo, /Impianto/);
  });
});
