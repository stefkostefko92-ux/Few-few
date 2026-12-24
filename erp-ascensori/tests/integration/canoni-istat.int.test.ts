// Абонаментите — издаване на пакет и ISTAT (docs/spec/canoni-istat.md,
// критерии 2 и 3), през реална база.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let direzione: Sessione;
let tecnico: Sessione;
let operatore: Sessione;
let studioId: string;

after(() => prisma.$disconnect());

before(async () => {
  direzione = await comeRuolo("DIREZIONE");
  tecnico = await comeRuolo("TECNICO");
  operatore = await comeRuolo("OPERATORE");
  const lista = await direzione.get<{
    righe: { id: string; ragioneSociale: string | null }[];
  }>("/api/amministratori?size=50");
  const studio = lista.dati.righe.find((r) =>
    r.ragioneSociale?.includes("Bianchi"),
  );
  assert.ok(studio, "сийдът има Studio Bianchi (с реквизити за SDI)");
  studioId = studio.id;
});

/** Чернова с един ред; без администратор — без реквизити за SDI. */
async function bozza(conCliente = true) {
  const f = await direzione.post<{ id: string; numero: string }>(
    "/api/fatture",
    {
      oggetto: unico("Canone"),
      amministratoreId: conCliente ? studioId : null,
      tipo: "EMESSA",
    },
  );
  assert.equal(f.status, 201, JSON.stringify(f.dati));
  const v = await direzione.post(`/api/fatture/${f.dati.id}/voci`, {
    descrizione: "Canone di manutenzione impianti — periodo di prova",
    quantita: "1",
    prezzoUnitario: "300.00",
    aliquotaIva: "22",
  });
  assert.equal(v.status, 201, JSON.stringify(v.dati));
  return f.dati;
}

interface Esito {
  emesse: string[];
  scartate: { numero: string; motivi: string[] }[];
  saltate: string[];
}

describe("издаване на пакет (част 1)", () => {
  test("списъкът показва проблемите; пакетът издава годните, отхвърля другите", async () => {
    const a = await bozza();
    const b = await bozza();
    const c = await bozza(false);
    const l = await direzione.get<{
      righe: { id: string; problemi: string[] }[];
    }>("/api/fatture/da-emettere");
    assert.equal(l.status, 200, JSON.stringify(l.dati));
    const riga = (id: string) => l.dati.righe.find((r) => r.id === id);
    assert.deepEqual(riga(a.id)?.problemi, []);
    assert.ok((riga(c.id)?.problemi.length ?? 0) > 0, "без клиент");

    const r = await direzione.post<Esito>("/api/fatture/emetti", {
      ids: [a.id, b.id, c.id],
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.deepEqual(r.dati.emesse.sort(), [a.numero, b.numero].sort());
    assert.equal(r.dati.scartate.length, 1);
    assert.equal(r.dati.scartate[0].numero, c.numero);
    assert.ok(r.dati.scartate[0].motivi.length > 0);
    const stati = await prisma.fattura.findMany({
      where: { id: { in: [a.id, b.id, c.id] } },
      select: { id: true, stato: true },
    });
    const per = new Map(stati.map((s) => [s.id, s.stato]));
    assert.equal(per.get(a.id), "EMESSA");
    assert.equal(per.get(c.id), "BOZZA", "отхвърлената остава чернова");

    // Вече издадената и непознатата се пропускат, не падат.
    const di = await direzione.post<Esito>("/api/fatture/emetti", {
      ids: [a.id, randomUUID()],
    });
    assert.equal(di.status, 200);
    assert.deepEqual(di.dati.emesse, []);
    assert.equal(di.dati.saltate.length, 2);
  });

  test("нулев тотал и чернова по договор без кондоминиума му → отхвърлени", async () => {
    const zero = await direzione.post<{ id: string; numero: string }>(
      "/api/fatture",
      { oggetto: unico("Zero"), amministratoreId: studioId, tipo: "EMESSA" },
    );
    assert.equal(zero.status, 201);
    await direzione.post(`/api/fatture/${zero.dati.id}/voci`, {
      descrizione: "Omaggio",
      quantita: "1",
      prezzoUnitario: "0",
      aliquotaIva: "22",
    });
    // Чернова, родена преди поправката: договор с кондоминиум, фактура — без.
    const cond = await direzione.get<{ righe: { id: string }[] }>(
      "/api/condomini?size=1",
    );
    const c = await direzione.post<{ id: string }>("/api/contratti", {
      oggetto: unico("Contratto vecchio"),
      canone: "300.00",
      dataInizio: "2026-01-01",
      dataFine: "2027-12-31",
      amministratoreId: studioId,
      condominioId: cond.dati.righe[0].id,
    });
    assert.equal(c.status, 201, JSON.stringify(c.dati));
    const vecchia = await bozza();
    await prisma.fattura.update({
      where: { id: vecchia.id },
      data: { contrattoId: c.dati.id, condominioId: null },
    });
    const r = await direzione.post<Esito>("/api/fatture/emetti", {
      ids: [zero.dati.id, vecchia.id],
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.deepEqual(r.dati.emesse, []);
    const motivi = Object.fromEntries(
      r.dati.scartate.map((x) => [x.numero, x.motivi.join(" ")]),
    );
    assert.match(motivi[zero.dati.numero] ?? "", /totale/i);
    assert.match(motivi[vecchia.numero] ?? "", /condominio/i);
  });

  test("одитът: преходът „от → до“ в транзакцията, с общ номер на пакета", async () => {
    const a = await bozza();
    const b = await bozza();
    const r = await direzione.post<Esito>("/api/fatture/emetti", {
      ids: [a.id, b.id, a.id],
    });
    assert.equal(r.dati.emesse.length, 2, "повторенията се махат");
    const tracce = await prisma.auditLog.findMany({
      where: {
        entita: "fatture",
        entitaId: { in: [a.id, b.id] },
        azione: "STATE_CHANGE",
      },
      select: { dettagli: true },
    });
    assert.equal(tracce.length, 2);
    const d = tracce.map((t) => t.dettagli as Record<string, unknown>);
    assert.deepEqual((d[0].valori as { stato: unknown }).stato, {
      da: "BOZZA",
      a: "EMESSA",
    });
    assert.ok(d[0].lotto && d[0].lotto === d[1].lotto, "един пакет");
  });

  test("партидите на един избор носят ЕДИН лот, подаден от интерфейса", async () => {
    const a = await bozza();
    const b = await bozza();
    const lotto = randomUUID();
    for (const id of [a.id, b.id]) {
      const r = await direzione.post<Esito>("/api/fatture/emetti", {
        ids: [id],
        lotto,
      });
      assert.equal(r.status, 200, JSON.stringify(r.dati));
    }
    const tracce = await prisma.auditLog.findMany({
      where: {
        entita: "fatture",
        entitaId: { in: [a.id, b.id] },
        azione: "STATE_CHANGE",
      },
      select: { dettagli: true },
    });
    assert.deepEqual(
      tracce.map((t) => (t.dettagli as { lotto?: string }).lotto),
      [lotto, lotto],
    );
    assert.equal(
      (
        await direzione.post("/api/fatture/emetti", {
          ids: [a.id],
          lotto: "non-un-uuid",
        })
      ).status,
      400,
    );
  });

  test("два едновременни пакета — всяка фактура се издава веднъж", async () => {
    const f = await bozza();
    const [x, y] = await Promise.all([
      direzione.post<Esito>("/api/fatture/emetti", { ids: [f.id] }),
      direzione.post<Esito>("/api/fatture/emetti", { ids: [f.id] }),
    ]);
    assert.equal(
      [...x.dati.emesse, ...y.dati.emesse].filter((n) => n === f.numero).length,
      1,
    );
    const eventi = await prisma.auditLog.count({
      where: { entita: "fatture", entitaId: f.id, azione: "STATE_CHANGE" },
    });
    assert.equal(eventi, 1, "един преход в одита");
  });

  test("TECNICO и OPERATORE не издават", async () => {
    const f = await bozza();
    for (const s of [tecnico, operatore])
      assert.equal(
        (await s.post("/api/fatture/emetti", { ids: [f.id] })).status,
        403,
      );
    assert.equal((await tecnico.get("/api/fatture/da-emettere")).status, 403);
  });
});

async function contratto(clausola: { quota: number } | null) {
  const c = await direzione.post<{ id: string }>("/api/contratti", {
    oggetto: unico("Contratto ISTAT"),
    canone: "1200.00",
    dataInizio: "2026-01-01",
    dataFine: "2028-12-31",
    amministratoreId: studioId,
  });
  assert.equal(c.status, 201, JSON.stringify(c.dati));
  if (clausola) {
    const k = await direzione.patch(`/api/contratti/${c.dati.id}/istat`, {
      quota: clausola.quota,
      soloAumento: true,
    });
    assert.equal(k.status, 200, JSON.stringify(k.dati));
  }
  const s = await direzione.patch(`/api/contratti/${c.dati.id}/stato`, {
    stato: "ATTIVO",
  });
  assert.equal(s.status, 200, JSON.stringify(s.dati));
  return c.dati.id;
}

describe("ISTAT (част 2)", () => {
  test("клаузата я задава само DIREZIONE+, полетата „ultimo“ не идват отвън", async () => {
    const id = await contratto(null);
    const responsabile = await comeRuolo("RESPONSABILE");
    assert.equal(
      (
        await responsabile.patch(`/api/contratti/${id}/istat`, {
          quota: 100,
          soloAumento: true,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await direzione.patch(`/api/contratti/${id}/istat`, {
          quota: 150,
          soloAumento: true,
        })
      ).status,
      400,
    );
    // Общата схема на договора не приема клаузата (и „ultimo“).
    await direzione.put(`/api/contratti/${id}`, {
      istatQuota: 100,
      istatUltimoAnno: 1999,
    });
    const c = await prisma.contratto.findUniqueOrThrow({ where: { id } });
    assert.equal(c.istatQuota, null);
    assert.equal(c.istatUltimoAnno, null);
  });

  test("преглед, прилагане с одит; същата година с друга отправка — нищо", async () => {
    const con = await contratto({ quota: 75 });
    const senza = await contratto(null);
    const corpo = {
      anno: 2026,
      variazione: "1,3",
      riferimento: "FOI set. 2026",
    };
    const ant = await direzione.post<{
      righe: {
        id: string;
        attuale: string;
        nuovo: string;
        giaAdeguato: boolean;
      }[];
    }>("/api/contratti/istat/anteprima", corpo);
    assert.equal(ant.status, 200, JSON.stringify(ant.dati));
    const r = ant.dati.righe.find((x) => x.id === con);
    assert.equal(r?.attuale, "1200.00");
    assert.equal(r?.nuovo, "1211.70", "75 % от 1,30 %");
    assert.equal(r?.giaAdeguato, false);
    assert.ok(!ant.dati.righe.some((x) => x.id === senza), "без клауза");

    const app = await direzione.post<{ aggiornati: number }>(
      "/api/contratti/istat/applica",
      { ...corpo, ids: [con, senza] },
    );
    assert.equal(app.status, 200, JSON.stringify(app.dati));
    assert.equal(app.dati.aggiornati, 1);
    const dopo = await prisma.contratto.findUniqueOrThrow({
      where: { id: con },
    });
    assert.equal(String(dopo.canone), "1211.7");
    assert.equal(dopo.istatUltimoAnno, 2026);
    const traccia = await prisma.auditLog.findFirst({
      where: { entita: "contratti", entitaId: con, azione: "UPDATE" },
      orderBy: { seq: "desc" },
    });
    const det = traccia?.dettagli as {
      canone: { da: string; a: string };
      variazioneBp: number;
      quota: number;
      anno: number;
    };
    assert.deepEqual(det.canone, { da: "1200.00", a: "1211.70" });
    assert.equal(det.variazioneBp, 130);
    assert.equal(det.quota, 75);
    assert.equal(det.anno, 2026);
    assert.equal(
      String(
        (await prisma.contratto.findUniqueOrThrow({ where: { id: senza } }))
          .canone,
      ),
      "1200",
      "без клауза — не се пипа",
    );

    const ancora = await direzione.post<{ aggiornati: number }>(
      "/api/contratti/istat/applica",
      { ...corpo, riferimento: "FOI 09/2026", ids: [con] },
    );
    assert.equal(ancora.dati.aggiornati, 0, "една година — веднъж");
  });

  test("„solo aumento“ при спад; невалидно изменение → 400; TECNICO → 403", async () => {
    const id = await contratto({ quota: 100 });
    const r = await direzione.post<{ aggiornati: number }>(
      "/api/contratti/istat/applica",
      { anno: 2026, variazione: "-0,4", riferimento: "FOI x", ids: [id] },
    );
    assert.equal(r.status, 200);
    assert.equal(
      String(
        (await prisma.contratto.findUniqueOrThrow({ where: { id } })).canone,
      ),
      "1200",
    );
    assert.equal(
      (
        await direzione.post("/api/contratti/istat/anteprima", {
          anno: 2026,
          variazione: "1,234",
          riferimento: "FOI",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await tecnico.post("/api/contratti/istat/anteprima", {
          anno: 2026,
          variazione: "1",
          riferimento: "FOI x",
        })
      ).status,
      403,
    );
  });

  test("бъдеща година → 400 (не маркира договорите за години напред)", async () => {
    const r = await direzione.post("/api/contratti/istat/anteprima", {
      anno: new Date().getFullYear() + 2,
      variazione: "1",
      riferimento: "FOI futuro",
    });
    assert.equal(r.status, 400, JSON.stringify(r.dati));
  });

  test("форма, отворена преди ISTAT, не връща стария абонамент (409)", async () => {
    const id = await contratto({ quota: 100 });
    const letto = await direzione.get<{ updatedAt: string }>(
      `/api/contratti/${id}`,
    );
    const app = await direzione.post<{ aggiornati: number }>(
      "/api/contratti/istat/applica",
      { anno: 2026, variazione: "2", riferimento: "FOI stale", ids: [id] },
    );
    assert.equal(app.dati.aggiornati, 1);
    const sosp = await direzione.patch(`/api/contratti/${id}/stato`, {
      stato: "SOSPESO",
    });
    assert.equal(sosp.status, 200, JSON.stringify(sosp.dati));
    const vecchia = await direzione.put(`/api/contratti/${id}`, {
      canone: "1200.00",
      versione: letto.dati.updatedAt,
    });
    assert.equal(vecchia.status, 409, JSON.stringify(vecchia.dati));
    assert.equal(
      String(
        (await prisma.contratto.findUniqueOrThrow({ where: { id } })).canone,
      ),
      "1224",
      "абонаментът след ISTAT остава",
    );
    const fresca = await direzione.get<{ updatedAt: string }>(
      `/api/contratti/${id}`,
    );
    const ok = await direzione.put(`/api/contratti/${id}`, {
      note: "aggiornato",
      versione: fresca.dati.updatedAt,
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.dati));
  });

  test("веригата на одита остава цяла", async () => {
    const admin = await comeRuolo("ADMIN");
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.status, 200);
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
