// Повиквания, дежурства и сигнал от QR през реална база — критериите 2 и 3 от
// docs/spec/chiamate.md.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { comeRuolo, Sessione, BASE, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { cancellaDatiChiamanti } from "../../src/lib/retention-runner";

let operatore: Sessione;
let responsabile: Sessione;
let tecnico: Sessione;
let direzione: Sessione;
let impiantoId: string;
let matricola: string;
let assegnatoId: string;
let reperibileId: string;

after(() => prisma.$disconnect());

/** Публична заявка — без бисквитки, както от телефона на живущия. */
async function pubblica<T = Record<string, unknown>>(
  metodo: string,
  percorso: string,
  corpo?: unknown,
): Promise<{ status: number; dati: T }> {
  const r = await fetch(BASE + percorso, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const t = await r.text();
  return { status: r.status, dati: (t ? JSON.parse(t) : {}) as T };
}

before(async () => {
  operatore = await comeRuolo("OPERATORE");
  responsabile = await comeRuolo("RESPONSABILE");
  tecnico = await comeRuolo("TECNICO");
  direzione = await comeRuolo("DIREZIONE");

  matricola = unico("CH").toUpperCase();
  const imp = await direzione.post<{ id: string }>("/api/impianti", {
    matricola,
    marca: "Kone",
    modello: "MonoSpace",
  });
  assert.equal(imp.status, 201, JSON.stringify(imp.dati));
  impiantoId = imp.dati.id;

  const dip = await direzione.get<{ righe: { id: string; tipo: string }[] }>(
    "/api/dipendenti?size=50",
  );
  const tecnici = dip.dati.righe.filter((d) => d.tipo === "TECNICO");
  assert.ok(tecnici.length >= 1, "сийдът има техници");
  assegnatoId = tecnici[0].id;
  const a = await responsabile.post("/api/assegnazioni", {
    impiantoId,
    dipendenteId: assegnatoId,
  });
  assert.equal(a.status, 201, JSON.stringify(a.dati));

  // Дежурен СЕГА: който е, ако има; иначе смяна от един час около момента.
  const rep = await operatore.get<{ ora: { dipendenteId: string } | null }>(
    "/api/reperibilita",
  );
  assert.equal(rep.status, 200, JSON.stringify(rep.dati));
  if (rep.dati.ora) reperibileId = rep.dati.ora.dipendenteId;
  else {
    reperibileId = (tecnici[1] ?? tecnici[0]).id;
    const t = await responsabile.post("/api/reperibilita", {
      dipendenteId: reperibileId,
      inizio: new Date(Date.now() - 30 * 60_000).toISOString(),
      fine: new Date(Date.now() + 30 * 60_000).toISOString(),
    });
    assert.equal(t.status, 201, JSON.stringify(t.dati));
  }
});

async function nuova(corpo: Record<string, unknown> = {}) {
  const r = await operatore.post<{ id: string; numero: string }>(
    "/api/chiamate",
    { canale: "TELEFONO", tipo: "GUASTO_FERMO", impiantoId, ...corpo },
  );
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati;
}

describe("повикване → ордин", () => {
  test("номер по фирма, предложение с причина, ордин EMESSO от сигнала", async () => {
    const ricevutaAt = new Date(Date.now() - 12 * 60_000);
    const c = await nuova({
      tipo: "PERSONA_BLOCCATA",
      ricevutaAt: ricevutaAt.toISOString(),
      nomeChiamante: "Portiere",
      telefonoChiamante: "+39 02 1234567",
    });
    assert.match(c.numero, /^CH-\d{4}-\d{4}$/);

    const det = await operatore.get<{
      suggerimento: {
        dipendenteId: string;
        motivo: string;
        nome: string;
      } | null;
    }>(`/api/chiamate/${c.id}`);
    assert.equal(det.status, 200);
    // Блокиран човек → дежурният, посред бял ден или нощем.
    assert.equal(det.dati.suggerimento?.dipendenteId, reperibileId);
    assert.equal(det.dati.suggerimento?.motivo, "reperibile");
    assert.ok(det.dati.suggerimento?.nome, "името — за бутона, не UUID");

    const o = await operatore.post<{ id: string; numero: string }>(
      `/api/chiamate/${c.id}/ordine`,
      { tecnicoId: reperibileId },
    );
    assert.equal(o.status, 201, JSON.stringify(o.dati));
    const ordine = await prisma.ordineLavoro.findUnique({
      where: { id: o.dati.id },
      include: { storico: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(ordine?.stato, "EMESSO");
    assert.equal(ordine?.priorita, "EMERGENZA");
    assert.equal(ordine?.tecnicoId, reperibileId);
    assert.equal(ordine?.impiantoId, impiantoId);
    assert.equal(
      ordine?.segnalatoAt?.getTime(),
      ricevutaAt.getTime(),
      "часовникът тръгва от сигнала",
    );
    assert.deepEqual(
      ordine?.storico.map((s) => s.statoNuovo),
      ["BOZZA", "EMESSO"],
    );
    const ch = await prisma.chiamata.findUnique({ where: { id: c.id } });
    assert.equal(ch?.stato, "IN_GESTIONE");
    assert.equal(ch?.ordineLavoroId, o.dati.id);

    // Втори ордин за същото повикване — не.
    assert.equal(
      (await operatore.post(`/api/chiamate/${c.id}/ordine`, {})).status,
      409,
    );
    // Повикване с ордин не се анулира.
    assert.equal(
      (
        await operatore.patch(`/api/chiamate/${c.id}/stato`, {
          stato: "ANNULLATA",
          esito: "prova",
        })
      ).status,
      409,
    );

    // Ординът стига COMPLETATO → повикването се затваря само.
    for (const stato of ["CONFERMATO", "IN_LAVORO", "COMPLETATO"])
      assert.equal(
        (await direzione.patch(`/api/ordini/${o.dati.id}/stato`, { stato }))
          .status,
        200,
        stato,
      );
    const chiusa = await prisma.chiamata.findUnique({ where: { id: c.id } });
    assert.equal(chiusa?.stato, "CHIUSA");
    assert.ok(chiusa?.chiusaAt);
  });

  test("оспорен ордин отваря наново повикването, което е затворил", async () => {
    // Преглед на Кодаджията, PR #570: COMPLETATO → CONTESTATO оставяше
    // повикването затворено, а работата — неприета.
    const c = await nuova({ tipo: "GUASTO_IN_SERVIZIO" });
    const o = await operatore.post<{ id: string }>(
      `/api/chiamate/${c.id}/ordine`,
      {},
    );
    assert.equal(o.status, 201, JSON.stringify(o.dati));
    for (const stato of ["CONFERMATO", "IN_LAVORO", "COMPLETATO"])
      await direzione.patch(`/api/ordini/${o.dati.id}/stato`, { stato });
    assert.equal(
      (await prisma.chiamata.findUniqueOrThrow({ where: { id: c.id } })).stato,
      "CHIUSA",
    );
    assert.equal(
      (
        await direzione.patch(`/api/ordini/${o.dati.id}/stato`, {
          stato: "CONTESTATO",
        })
      ).status,
      200,
    );
    const riaperta = await prisma.chiamata.findUniqueOrThrow({
      where: { id: c.id },
    });
    assert.equal(riaperta.stato, "IN_GESTIONE");
    assert.equal(riaperta.chiusaAt, null);
    assert.equal(riaperta.esito, null);
    // Ръчно затворено повикване не се пипа от ордина.
    const m = await nuova({ tipo: "GUASTO_IN_SERVIZIO" });
    const om = await operatore.post<{ id: string }>(
      `/api/chiamate/${m.id}/ordine`,
      {},
    );
    await operatore.patch(`/api/chiamate/${m.id}/stato`, {
      stato: "CHIUSA",
      esito: "Risolto al telefono",
    });
    for (const stato of ["CONFERMATO", "IN_LAVORO", "COMPLETATO", "CONTESTATO"])
      await direzione.patch(`/api/ordini/${om.dati.id}/stato`, { stato });
    const manuale = await prisma.chiamata.findUniqueOrThrow({
      where: { id: m.id },
    });
    assert.equal(manuale.stato, "CHIUSA");
    assert.equal(manuale.esito, "Risolto al telefono");
  });

  test("затваряне без ордин иска причина; чуждо повикване → 404", async () => {
    const c = await nuova({ tipo: "ALTRO" });
    assert.equal(
      (
        await operatore.patch(`/api/chiamate/${c.id}/stato`, {
          stato: "CHIUSA",
        })
      ).status,
      400,
    );
    const r = await operatore.patch<{ stato: string }>(
      `/api/chiamate/${c.id}/stato`,
      { stato: "CHIUSA", esito: "Informazione data al telefono" },
    );
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.stato, "CHIUSA");
    // IN_GESTIONE не се влиза с PATCH — само през ордин.
    const c2 = await nuova();
    assert.equal(
      (
        await operatore.patch(`/api/chiamate/${c2.id}/stato`, {
          stato: "IN_GESTIONE",
          esito: "x".repeat(5),
        })
      ).status,
      400,
    );
    assert.equal(
      (await operatore.get(`/api/chiamate/${randomUUID()}`)).status,
      404,
    );
  });

  test("списъкът показва отворените, филтър по състояние", async () => {
    const c = await nuova({ descrizione: unico("Rumore") });
    const r = await operatore.get<{ righe: { id: string; stato: string }[] }>(
      "/api/chiamate?stato=NUOVA&size=100",
    );
    assert.equal(r.status, 200);
    assert.ok(r.dati.righe.some((x) => x.id === c.id));
    assert.ok(r.dati.righe.every((x) => x.stato === "NUOVA"));
    // CLIENTE не вижда вътрешния модул.
    const cliente = new Sessione();
    assert.equal(await cliente.entra("cliente@erp-ascensori.local"), 200);
    assert.equal((await cliente.get("/api/chiamate")).status, 403);
  });
});

describe("дежурства", () => {
  const giorno = (h: number) =>
    new Date(Date.UTC(2031, 0, 15, h)).toISOString();

  test("застъпване → 422; ръб до ръб — позволено; TECNICO не пише", async () => {
    const a = await responsabile.post<{ id: string }>("/api/reperibilita", {
      dipendenteId: assegnatoId,
      inizio: giorno(0),
      fine: giorno(8),
    });
    assert.equal(a.status, 201, JSON.stringify(a.dati));
    const sovrapposto = await responsabile.post<{ error: string }>(
      "/api/reperibilita",
      { dipendenteId: assegnatoId, inizio: giorno(7), fine: giorno(9) },
    );
    assert.equal(sovrapposto.status, 422);
    assert.match(sovrapposto.dati.error, /sovrappone/);
    const contiguo = await responsabile.post<{ id: string }>(
      "/api/reperibilita",
      {
        dipendenteId: assegnatoId,
        inizio: giorno(8),
        fine: giorno(18),
      },
    );
    assert.equal(contiguo.status, 201);
    assert.equal(
      (
        await tecnico.post("/api/reperibilita", {
          dipendenteId: assegnatoId,
          inizio: giorno(20),
          fine: giorno(22),
        })
      ).status,
      403,
    );
    // Край преди начало.
    assert.equal(
      (
        await responsabile.post("/api/reperibilita", {
          dipendenteId: assegnatoId,
          inizio: giorno(23),
          fine: giorno(22),
        })
      ).status,
      422,
    );
    for (const id of [a.dati.id, contiguo.dati.id])
      assert.equal(
        (await responsabile.del(`/api/reperibilita/${id}`)).status,
        200,
      );
  });
});

describe("сигнал от QR (публичен)", () => {
  test("без сесия → 201 и статус без личните данни", async () => {
    const r = await pubblica<{ codice: string; numero: string }>(
      "POST",
      "/api/segnalazioni",
      {
        matricola,
        tipo: "GUASTO_FERMO",
        descrizione: "La cabina non arriva al piano terra",
        telefono: "+39 333 1234567",
        consensoRichiamata: true,
      },
    );
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    assert.match(r.dati.codice, /^[A-Za-z0-9_-]{22}$/);
    const ch = await prisma.chiamata.findFirst({
      where: { codicePubblico: r.dati.codice },
    });
    assert.equal(ch?.canale, "QR");
    assert.equal(ch?.impiantoId, impiantoId);
    assert.equal(ch?.telefonoChiamante, "+39 333 1234567");

    const s = await pubblica<Record<string, unknown>>(
      "GET",
      `/api/segnalazioni/${r.dati.codice}`,
    );
    assert.equal(s.status, 200);
    assert.equal(s.dati.stato, "RICEVUTA");
    const testo = JSON.stringify(s.dati);
    assert.ok(!testo.includes("333"), "телефонът не излиза");
    assert.ok(!testo.includes(impiantoId), "вътрешният ключ не излиза");
    assert.equal(
      (await pubblica("GET", `/api/segnalazioni/${"x".repeat(22)}`)).status,
      404,
    );
  });

  test("капанът и непознатата матрикола не записват нищо", async () => {
    const prima = await prisma.chiamata.count({ where: { impiantoId } });
    const bot = await pubblica<{ codice: string }>(
      "POST",
      "/api/segnalazioni",
      {
        matricola,
        tipo: "ALTRO",
        descrizione: "Compra ora!!!",
        sito: "https://spam.example",
      },
    );
    assert.equal(bot.status, 201, "ботът не научава, че е хванат");
    assert.equal(await prisma.chiamata.count({ where: { impiantoId } }), prima);
    assert.equal(
      (await pubblica("GET", `/api/segnalazioni/${bot.dati.codice}`)).status,
      404,
    );
    const ignota = await pubblica<{ error: string }>(
      "POST",
      "/api/segnalazioni",
      {
        matricola: unico("NONESISTE"),
        tipo: "GUASTO_FERMO",
        descrizione: "Non funziona",
      },
    );
    assert.equal(ignota.status, 404);
  });

  test("над квотата на асансьора: статусът на отворения сигнал, без нов запис", async () => {
    const m = unico("RL").toUpperCase();
    const imp = await direzione.post<{ id: string }>("/api/impianti", {
      matricola: m,
      marca: "Otis",
      modello: "Gen2",
    });
    assert.equal(imp.status, 201);
    const risposte: {
      status: number;
      dati: { codice: string; giaSegnalato?: boolean };
    }[] = [];
    for (let i = 0; i < 11; i++)
      risposte.push(
        await pubblica("POST", "/api/segnalazioni", {
          matricola: m,
          tipo: "GUASTO_IN_SERVIZIO",
          descrizione: `Rumore in cabina ${i}`,
        }),
      );
    assert.deepEqual(
      risposte.slice(0, 10).map((r) => r.status),
      Array(10).fill(201),
    );
    // Живущият не е отказан — вижда последния отворен сигнал за асансьора.
    assert.equal(risposte[10].status, 200);
    assert.equal(risposte[10].dati.giaSegnalato, true);
    assert.equal(risposte[10].dati.codice, risposte[9].dati.codice);
    assert.equal(
      await prisma.chiamata.count({ where: { impiantoId: imp.dati.id } }),
      10,
      "нищо ново не е записано",
    );
  });

  test("над квотата блокиран човек минава и не потъва в по-лек сигнал", async () => {
    // Преглед на Кодаджията, PR #570: при пълна квота „persona bloccata“ се
    // сливаше с отворен „ALTRO“ — без запис, без известие, с ORDINARIA.
    const m = unico("RLP").toUpperCase();
    const imp = await direzione.post<{ id: string }>("/api/impianti", {
      matricola: m,
      marca: "Otis",
      modello: "Gen2",
    });
    assert.equal(imp.status, 201);
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await pubblica("POST", "/api/segnalazioni", {
            matricola: m,
            tipo: "ALTRO",
            descrizione: `Luce spenta ${i}`,
          })
        ).status,
        201,
      );
    const persona = await pubblica<{ codice: string; giaSegnalato?: boolean }>(
      "POST",
      "/api/segnalazioni",
      { matricola: m, tipo: "PERSONA_BLOCCATA" },
    );
    assert.equal(persona.status, 201, JSON.stringify(persona.dati));
    assert.equal(persona.dati.giaSegnalato, undefined);
    const ch = await prisma.chiamata.findFirst({
      where: { codicePubblico: persona.dati.codice },
    });
    assert.equal(ch?.tipo, "PERSONA_BLOCCATA");
    assert.equal(ch?.stato, "NUOVA");

    // Вторият сигнал за затворения човек отива при първия — без нов запис.
    const ancora = await pubblica<{ codice: string; giaSegnalato?: boolean }>(
      "POST",
      "/api/segnalazioni",
      { matricola: m, tipo: "PERSONA_BLOCCATA" },
    );
    assert.equal(ancora.status, 200);
    assert.equal(ancora.dati.giaSegnalato, true);
    assert.equal(ancora.dati.codice, persona.dati.codice);
    assert.equal(
      await prisma.chiamata.count({ where: { impiantoId: imp.dati.id } }),
      11,
    );
  });

  test("„Risolta“ само след свършена работа; анулиран ордин затваря сигнала", async () => {
    const m = unico("ST").toUpperCase();
    const imp = await direzione.post<{ id: string }>("/api/impianti", {
      matricola: m,
      marca: "Schindler",
      modello: "5500",
    });
    assert.equal(imp.status, 201);
    const segnala = async () => {
      const r = await pubblica<{ codice: string }>(
        "POST",
        "/api/segnalazioni",
        {
          matricola: m,
          tipo: "GUASTO_IN_SERVIZIO",
          descrizione: "Porte lente al piano",
        },
      );
      assert.equal(r.status, 201, JSON.stringify(r.dati));
      const ch = await prisma.chiamata.findFirstOrThrow({
        where: { codicePubblico: r.dati.codice },
      });
      const o = await operatore.post<{ id: string }>(
        `/api/chiamate/${ch.id}/ordine`,
        {},
      );
      assert.equal(o.status, 201, JSON.stringify(o.dati));
      return { codice: r.dati.codice, chiamataId: ch.id, ordineId: o.dati.id };
    };
    const statoDi = async (codice: string) =>
      (await pubblica<{ stato: string }>("GET", `/api/segnalazioni/${codice}`))
        .dati.stato;

    // 1. Ординът е анулиран → повикването се затваря, без „Risolta“.
    const a = await segnala();
    assert.equal(
      (
        await direzione.patch(`/api/ordini/${a.ordineId}/stato`, {
          stato: "ANNULLATO",
          nota: "Doppione",
        })
      ).status,
      200,
    );
    const chA = await prisma.chiamata.findUnique({
      where: { id: a.chiamataId },
    });
    assert.equal(chA?.stato, "CHIUSA");
    assert.ok(chA?.chiusaAt);
    assert.equal(await statoDi(a.codice), "CHIUSA_SENZA_INTERVENTO");

    // 2. Затворено на ръка, докато техникът още работи → „организирано“,
    //    „Risolta“ — едва когато ординът е завършен.
    const b = await segnala();
    assert.equal(
      (
        await operatore.patch(`/api/chiamate/${b.chiamataId}/stato`, {
          stato: "CHIUSA",
          esito: "Gestita al telefono",
        })
      ).status,
      200,
    );
    assert.equal(await statoDi(b.codice), "ORGANIZZATO");
    for (const stato of ["CONFERMATO", "IN_LAVORO", "COMPLETATO"])
      assert.equal(
        (await direzione.patch(`/api/ordini/${b.ordineId}/stato`, { stato }))
          .status,
        200,
        stato,
      );
    assert.equal(await statoDi(b.codice), "RISOLTA");
  });

  test("описанието е задължително освен при блокиран човек", async () => {
    const senza = await pubblica("POST", "/api/segnalazioni", {
      matricola,
      tipo: "GUASTO_FERMO",
    });
    assert.equal(senza.status, 400);
    const bloccato = await pubblica("POST", "/api/segnalazioni", {
      matricola,
      tipo: "PERSONA_BLOCCATA",
    });
    assert.equal(bloccato.status, 201);
  });
});

describe("срок за данните на подаващия", () => {
  test("12 месеца след затварянето падат името и телефона, не повикването", async () => {
    const vecchia = await nuova({
      tipo: "ALTRO",
      nomeChiamante: "Sig.ra Bianchi",
      telefonoChiamante: "+39 02 7654321",
    });
    const recente = await nuova({
      tipo: "ALTRO",
      nomeChiamante: "Portineria",
      telefonoChiamante: "+39 02 1112223",
    });
    const tredici = new Date();
    tredici.setUTCMonth(tredici.getUTCMonth() - 13);
    await prisma.chiamata.update({
      where: { id: vecchia.id },
      data: { stato: "CHIUSA", chiusaAt: tredici, esito: "prova" },
    });
    await prisma.chiamata.update({
      where: { id: recente.id },
      data: { stato: "CHIUSA", chiusaAt: new Date(), esito: "prova" },
    });
    assert.ok((await cancellaDatiChiamanti()) >= 1);
    const v = await prisma.chiamata.findUnique({ where: { id: vecchia.id } });
    assert.equal(v?.nomeChiamante, null);
    assert.equal(v?.telefonoChiamante, null);
    assert.equal(v?.numero, vecchia.numero, "повикването остава");
    const r = await prisma.chiamata.findUnique({ where: { id: recente.id } });
    assert.equal(r?.telefonoChiamante, "+39 02 1112223");
  });
});

describe("одитът", () => {
  test("повикванията и смените не чупят веригата на подписа", async () => {
    const admin = await comeRuolo("ADMIN");
    const v = await admin.post<{
      integro: boolean;
      corrotte?: string[];
      catenaRotta?: string[];
    }>("/api/audit/verifica", { limite: 2000 });
    assert.equal(v.status, 200);
    const righe = await prisma.auditLog.findMany({
      where: { id: { in: v.dati.corrotte ?? [] } },
      select: { azione: true, entita: true, dettagli: true },
    });
    assert.equal(v.dati.integro, true, JSON.stringify({ ...v.dati, righe }));
  });
});
