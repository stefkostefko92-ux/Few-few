// Връзката с Rilievi — docs/spec/rilievi.md, критерий 2, срещу фалшив
// Rilievi на 127.0.0.1:47811 (адресът идва от средата на тестовия сървър).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { RilieviFinto, CHIAVE_OK } from "./_rilievi";

const finto = new RilieviFinto();
let master: Sessione;
let admin: Sessione;
let operatore: Sessione;
let estranea: Sessione;
let tenantId: string;

async function creaAzienda(etichetta: string) {
  const slug = unico(etichetta)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-");
  const t = await master.post<{ id: string }>("/api/tenants", {
    slug,
    ragioneSociale: `Azienda ${etichetta}`,
    email: `${slug}@test.local`,
  });
  assert.equal(t.status, 201, JSON.stringify(t.dati));
  const utente = async (ruolo: string) => {
    const email = `${slug}-${ruolo.toLowerCase()}@test.local`;
    const u = await master.post("/api/utenti", {
      email,
      password: PASSWORD,
      nome: ruolo,
      cognome: etichetta,
      ruolo,
      tenantId: t.dati.id,
    });
    assert.equal(u.status, 201, JSON.stringify(u.dati));
    const s = new Sessione();
    assert.equal(await s.entra(email), 200);
    return s;
  };
  return { id: t.dati.id, utente };
}

before(async () => {
  await finto.avvia(47811);
  master = await comeRuolo("MASTER");
  const a = await creaAzienda("rilievi");
  tenantId = a.id;
  admin = await a.utente("ADMIN");
  operatore = await a.utente("OPERATORE");
  estranea = await (await creaAzienda("rilievi-altra")).utente("ADMIN");
});

after(async () => {
  await finto.ferma();
  await prisma.$disconnect();
});

interface Impianto {
  id: string;
  updatedAt: string;
}

async function impianto(matricola: string) {
  const r = await admin.post<Impianto>("/api/impianti", {
    matricola,
    marca: "Otis",
    modello: "Gen2",
    portata: 480,
    persone: 6,
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati;
}

function scheda(matricola: string, extra: Record<string, unknown> = {}) {
  const id = `c${unico("s")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")}`;
  finto.schede.push({
    id,
    // Огледът пише матрикулата иначе: с интервал и малки букви.
    matricola: matricola.toLowerCase().replace("-", " -"),
    aggiornataIl: new Date().toISOString(),
    campi: {
      marca: "OTIS",
      portataKg: "630",
      capienzaPersone: 8,
      fermate: 5,
      annoInstallazione: 1998,
      indirizzo: "Via Verdi 3",
      ...extra,
    },
  });
  return id;
}

interface Confronto {
  scheda: { id: string; link: string };
  altre: number;
  differenze: { campo: string; attuale: string; rilievo: string }[];
  error?: string;
}

describe("настройката", () => {
  test("без ключ: не е настроено, а сравнението казва защо", async () => {
    const st = await admin.get<{ configurata: boolean; disponibile: boolean }>(
      "/api/integrazioni/rilievi",
    );
    assert.equal(st.status, 200, JSON.stringify(st.dati));
    assert.deepEqual(
      { c: st.dati.configurata, d: st.dati.disponibile },
      { c: false, d: true },
    );
    const i = await impianto(unico("RIL0"));
    const r = await admin.get<{ error: string }>(
      `/api/impianti/${i.id}/rilievo`,
    );
    assert.equal(r.status, 409);
    assert.match(r.dati.error, /non configurato/);
  });

  test("ключът се пази шифрован, показва се префиксът; под ADMIN → 403; грешен формат → 400", async () => {
    assert.equal(
      (await operatore.put("/api/integrazioni/rilievi", { chiave: CHIAVE_OK }))
        .status,
      403,
    );
    assert.equal(
      (await admin.put("/api/integrazioni/rilievi", { chiave: "rk_x" })).status,
      400,
    );
    const r = await admin.put<{ prefisso: string }>(
      "/api/integrazioni/rilievi",
      { chiave: CHIAVE_OK },
    );
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.prefisso, "rk_test12345678_…");
    assert.ok(!JSON.stringify(r.dati).includes(CHIAVE_OK.slice(16)));
    const riga = await prisma.integrazioneRilievi.findFirstOrThrow({
      where: { tenantId },
    });
    assert.ok(!riga.chiaveCifrata.includes(CHIAVE_OK.slice(16)));
    assert.match(riga.chiaveCifrata, /^v1:/);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entita: "integrazioni_rilievi", tenantId },
      orderBy: { seq: "desc" },
    });
    assert.ok(!JSON.stringify(audit.dettagli).includes(CHIAVE_OK.slice(16)));
  });

  test("проверката на връзката; отказан ключ → ясна грешка", async () => {
    const ok = await admin.post<{ ok: boolean }>(
      "/api/integrazioni/rilievi/verifica",
      {},
    );
    assert.equal(ok.status, 200, JSON.stringify(ok.dati));
    assert.equal(ok.dati.ok, true);
    finto.modalita = "401";
    const no = await admin.post<{ error: string }>(
      "/api/integrazioni/rilievi/verifica",
      {},
    );
    finto.modalita = "ok";
    assert.equal(no.status, 502);
    assert.match(no.dati.error, /chiave/);
  });
});

describe("сравнението и прилагането", () => {
  test("разликите по матрикула; нищо не се записва", async () => {
    const m = unico("RIL-A").toUpperCase();
    const i = await impianto(m);
    const id = scheda(m);
    const r = await operatore.get<Confronto>(`/api/impianti/${i.id}/rilievo`);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.scheda.id, id);
    assert.match(r.dati.scheda.link, new RegExp(`/schede/${id}$`));
    assert.deepEqual(
      r.dati.differenze.map((d) => [d.campo, d.attuale, d.rilievo]),
      [
        ["portata", "480", "630"],
        ["persone", "6", "8"],
        ["fermate", "", "5"],
        ["anno", "", "1998"],
        ["indirizzo", "", "Via Verdi 3"],
      ],
    );
    const dopo = await prisma.impianto.findUniqueOrThrow({
      where: { id: i.id },
    });
    assert.equal(dopo.portata, 480);
  });

  test("прилагане само на избраното, с одит; сменен междувременно → 409", async () => {
    const m = unico("RIL-B").toUpperCase();
    const i = await impianto(m);
    const id = scheda(m);
    const corpo = {
      schedaId: id,
      campi: ["portata", "fermate"],
      versione: i.updatedAt,
    };
    const r = await operatore.post(`/api/impianti/${i.id}/rilievo`, corpo);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const dopo = await prisma.impianto.findUniqueOrThrow({
      where: { id: i.id },
    });
    assert.deepEqual(
      [dopo.portata, dopo.fermate, dopo.persone],
      [630, 5, 6],
      "само избраните",
    );
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entita: "impianti", entitaId: i.id, azione: "UPDATE" },
      orderBy: { seq: "desc" },
    });
    assert.match(JSON.stringify(audit.dettagli), /Rilievi/);
    const di_nuovo = await operatore.post(
      `/api/impianti/${i.id}/rilievo`,
      corpo,
    );
    assert.equal(di_nuovo.status, 409, "версията е стара");
  });

  test("карта с друга матрикула → 422, нищо не се записва", async () => {
    const i = await impianto(unico("RIL-C").toUpperCase());
    const altra = scheda(unico("ALTRA").toUpperCase());
    const r = await operatore.post<{ error: string }>(
      `/api/impianti/${i.id}/rilievo`,
      { schedaId: altra, campi: ["portata"], versione: i.updatedAt },
    );
    assert.equal(r.status, 422);
    assert.match(r.dati.error, /matricola/);
  });

  test("без карта → празно; Rilievi пада или отговаря с чужда форма → 502 с причина", async () => {
    const i = await impianto(unico("RIL-D").toUpperCase());
    const nessuna = await operatore.get<{ scheda: null }>(
      `/api/impianti/${i.id}/rilievo`,
    );
    assert.equal(nessuna.status, 200);
    assert.equal(nessuna.dati.scheda, null);
    for (const [modo, motivo] of [
      ["500", /non risponde|errore/i],
      ["malformata", /non valida/],
    ] as const) {
      finto.modalita = modo;
      const r = await operatore.get<{ error: string }>(
        `/api/impianti/${i.id}/rilievo`,
      );
      finto.modalita = "ok";
      assert.equal(r.status, 502, modo);
      assert.match(r.dati.error, motivo);
    }
  });

  test("чужда фирма → 404; веригата на одита е цяла", async () => {
    const i = await impianto(unico("RIL-E").toUpperCase());
    assert.equal(
      (await estranea.get(`/api/impianti/${i.id}/rilievo`)).status,
      404,
    );
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
