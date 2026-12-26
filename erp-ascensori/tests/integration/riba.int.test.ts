// Ri.Ba. — docs/spec/riba.md, критерии 2, през реална база. Своя фирма: кодът
// SIA, IBAN-ът и кондоминиумите са нейни, а кандидатите — точно изброими.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { BASE, comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let master: Sessione;
let admin: Sessione;
let responsabile: Sessione;
let estranea: Sessione;
let senzaSia: Sessione;

after(() => prisma.$disconnect());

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

const DATI = {
  ragioneSociale: "Ascensori Riba S.r.l.",
  partitaIva: "01234567890",
  codiceFiscale: "01234567890",
  indirizzo: "Via Roma 1",
  cap: "20121",
  citta: "Milano",
  provincia: "MI",
  iban: "IT60X0542811101000000123456",
};

before(async () => {
  master = await comeRuolo("MASTER");
  const a = await creaAzienda("riba");
  admin = await a.utente("ADMIN");
  responsabile = await a.utente("RESPONSABILE");
  const d = await admin.put("/api/dati-azienda", {
    ...DATI,
    codiceSia: "ab123",
  });
  assert.equal(d.status, 200, JSON.stringify(d.dati));
  estranea = await (await creaAzienda("riba-altra")).utente("ADMIN");
  senzaSia = await (await creaAzienda("riba-nosia")).utente("ADMIN");
  await senzaSia.put("/api/dati-azienda", DATI);
});

async function condominio(s = admin, banca = true) {
  const c = await s.post<{ id: string }>("/api/condomini", {
    nome: unico("Condominio Riba"),
    indirizzo: "Via Verdi 3",
    citta: "Milano",
    cap: "20122",
    provincia: "MI",
    codiceFiscale: "97012345678",
    ...(banca ? { abiAppoggio: "03069", cabAppoggio: "09400" } : {}),
  });
  assert.equal(c.status, 201, JSON.stringify(c.dati));
  return c.dati.id;
}

const fraGiorni = (n: number) =>
  new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** Издадена фактура към кондоминиума. */
async function fattura(
  condominioId: string,
  opz: { modalita?: string; scadenza?: string; s?: Sessione } = {},
) {
  const s = opz.s ?? admin;
  const f = await s.post<{ id: string; numero: string }>("/api/fatture", {
    oggetto: unico("Canone"),
    condominioId,
    tipo: "EMESSA",
    modalitaPagamento: opz.modalita ?? "MP12",
    dataScadenza: opz.scadenza ?? fraGiorni(30),
  });
  assert.equal(f.status, 201, JSON.stringify(f.dati));
  const v = await s.post(`/api/fatture/${f.dati.id}/voci`, {
    descrizione: "Canone di manutenzione",
    quantita: "1",
    prezzoUnitario: "300.00",
    aliquotaIva: "22",
  });
  assert.equal(v.status, 201, JSON.stringify(v.dati));
  const e = await s.patch(`/api/fatture/${f.dati.id}/stato`, {
    stato: "EMESSA",
  });
  assert.equal(e.status, 200, JSON.stringify(e.dati));
  return f.dati;
}

interface Candidati {
  creditore: string[];
  righe: { id: string; numero: string; importo: string; problemi: string[] }[];
}

interface Esiti {
  registrati: number;
  saltati: { id: string; motivo: string }[];
}

const candidati = async (s = admin) =>
  (await s.get<Candidati>(`/api/riba/candidati?scadenzaFino=${fraGiorni(90)}`))
    .dati;

async function distinta(ids: string[]) {
  const d = await admin.post<{
    id: string;
    numero: string;
    numeroEffetti: number;
  }>("/api/riba/distinte", { ids });
  assert.equal(d.status, 201, JSON.stringify(d.dati));
  return d.dati;
}

async function scarica(id: string, s = admin) {
  return fetch(`${BASE}/api/riba/distinte/${id}/file`, {
    headers: { Cookie: s.cookieHeader() },
  });
}

describe("кандидатите", () => {
  test("само MP12, издадени, с остатък; липсата на ABI/CAB — по име", async () => {
    const c = await condominio();
    const riba = await fattura(c);
    const bonifico = await fattura(c, { modalita: "MP05" });
    const senzaBanca = await fattura(await condominio(admin, false));
    const k = await candidati();
    assert.deepEqual(k.creditore, []);
    const per = new Map(k.righe.map((r) => [r.id, r]));
    assert.deepEqual(per.get(riba.id)?.problemi, []);
    assert.ok(!per.has(bonifico.id), "банков превод — не");
    assert.deepEqual(per.get(senzaBanca.id)?.problemi, [
      "ABI e CAB della banca d'appoggio mancanti o non validi",
    ]);
  });

  test("кредитор без код SIA: казва го, а дистинтата → 422", async () => {
    const c = await condominio(senzaSia);
    const f = await fattura(c, { s: senzaSia });
    const k = await candidati(senzaSia);
    assert.deepEqual(k.creditore, [
      "Codice SIA dell'azienda mancante o non valido (5 caratteri)",
    ]);
    const d = await senzaSia.post("/api/riba/distinte", { ids: [f.id] });
    assert.equal(d.status, 422);
  });
});

describe("дистинтата и файлът", () => {
  test("N × 7 + 2 записа по 120 знака; второто сваляне — същите байтове; одит", async () => {
    const c = await condominio();
    const a = await fattura(c);
    const b = await fattura(c);
    const d = await distinta([a.id, b.id]);
    assert.equal(d.numeroEffetti, 2);
    assert.match(d.numero, /^DR-\d{4}-\d{4}$/);

    const r1 = await scarica(d.id);
    assert.equal(r1.status, 200);
    assert.match(r1.headers.get("content-disposition") ?? "", /\.txt"$/);
    const t1 = await r1.text();
    const righe = t1.split("\r\n");
    assert.equal(righe.pop(), "");
    assert.equal(righe.length, 2 * 7 + 2);
    for (const r of righe) assert.equal(r.length, 120);
    assert.equal(righe[0].slice(1, 3), "IB");
    assert.equal(righe[0].slice(3, 8), "AB123");
    assert.equal(righe[righe.length - 1].slice(1, 3), "EF");
    // Сменена анагрифика не сменя вече генерирания файл.
    await admin.put("/api/dati-azienda", { ...DATI, codiceSia: "ZZ999" });
    const t2 = await (await scarica(d.id)).text();
    await admin.put("/api/dati-azienda", { ...DATI, codiceSia: "AB123" });
    assert.equal(t2, t1);
    assert.equal(
      await prisma.auditLog.count({
        where: { entita: "distinte_riba", entitaId: d.id, azione: "EXPORT" },
      }),
      2,
    );
    // Вече в дистинта — не е кандидат.
    assert.ok(!(await candidati()).righe.some((r) => r.id === a.id));
  });

  test("„saltate“ брои уникалните; повторен id не е пропусната фактура", async () => {
    const c = await condominio();
    const a = await fattura(c);
    const bonifico = await fattura(c, { modalita: "MP05" });
    const d = await admin.post<{ saltate: number; numeroEffetti: number }>(
      "/api/riba/distinte",
      { ids: [a.id, a.id, bonifico.id] },
    );
    assert.equal(d.status, 201, JSON.stringify(d.dati));
    assert.equal(d.dati.numeroEffetti, 1);
    assert.equal(d.dati.saltate, 1, "само банковият превод");
  });

  test("една фактура в две едновременни дистинти → една жива", async () => {
    const f = await fattura(await condominio());
    const esiti = await Promise.all([
      admin.post("/api/riba/distinte", { ids: [f.id] }),
      admin.post("/api/riba/distinte", { ids: [f.id] }),
    ]);
    assert.equal(
      esiti.filter((e) => e.status === 201).length,
      1,
      JSON.stringify(esiti.map((e) => [e.status, e.dati])),
    );
    assert.equal(
      await prisma.effettoRiba.count({
        where: { fatturaId: f.id, stato: { in: ["PRESENTATO", "PAGATO"] } },
      }),
      1,
    );
  });
});

describe("изходите", () => {
  const effettoDi = (fatturaId: string) =>
    prisma.effettoRiba.findFirstOrThrow({
      where: { fatturaId },
      orderBy: { createdAt: "desc" },
    });

  test("PAGATO → плащане MP12, фактурата е платена; второ отбелязване — пропуснато", async () => {
    const f = await fattura(await condominio());
    await distinta([f.id]);
    const e = await effettoDi(f.id);
    const r = await admin.post<Esiti>("/api/riba/esiti", {
      ids: [e.id],
      esito: "PAGATO",
      nota: "Accredito del 31",
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.registrati, 1);
    const fat = await prisma.fattura.findUniqueOrThrow({
      where: { id: f.id },
      include: { pagamenti: true },
    });
    assert.equal(fat.statoPagamento, "PAGATA");
    assert.equal(fat.pagamenti.length, 1);
    assert.equal(fat.pagamenti[0].modalita, "MP12");
    assert.equal(String(fat.pagamenti[0].importo), String(e.importo));
    const ancora = await admin.post<Esiti>("/api/riba/esiti", {
      ids: [e.id],
      esito: "INSOLUTO",
    });
    assert.deepEqual(ancora.dati, {
      registrati: 0,
      saltati: [{ id: e.id, motivo: "Esito già registrato" }],
    });

    // Изтритото плащане отменя изхода: ефектът е пак „представен“.
    const del = await admin.del(
      `/api/fatture/${f.id}/pagamenti/${fat.pagamenti[0].id}`,
    );
    assert.equal(del.status, 200, JSON.stringify(del.dati));
    const dopo = await prisma.effettoRiba.findUniqueOrThrow({
      where: { id: e.id },
    });
    assert.equal(dopo.stato, "PRESENTATO");
    assert.equal(dopo.pagamentoId, null);
    assert.equal(dopo.nota, null, "бележката от изхода пада с него");
    const traccia = await prisma.auditLog.findFirst({
      where: { entita: "effetti_riba", entitaId: e.id, azione: "STATE_CHANGE" },
      orderBy: { seq: "desc" },
    });
    assert.deepEqual(
      (traccia?.dettagli as { valori?: unknown } | null)?.valori,
      { stato: { da: "PAGATO", a: "PRESENTATO" } },
    );
  });

  test("PAGATO върху вече платена на ръка или сторнирана → пропуснато, без второ плащане", async () => {
    const pagata = await fattura(await condominio());
    const stornata = await fattura(await condominio());
    await distinta([pagata.id, stornata.id]);
    const ep = await effettoDi(pagata.id);
    const es = await effettoDi(stornata.id);
    // Длъжникът плати с превод; офисът го вписа преди изхода на банката.
    const man = await admin.post(`/api/fatture/${pagata.id}/pagamenti`, {
      importo: String(ep.importo),
      modalita: "MP05",
    });
    assert.equal(man.status, 201, JSON.stringify(man.dati));
    const st = await admin.patch(`/api/fatture/${stornata.id}/stato`, {
      stato: "STORNATA",
    });
    assert.equal(st.status, 200, JSON.stringify(st.dati));

    const r = await admin.post<Esiti>("/api/riba/esiti", {
      ids: [ep.id, es.id],
      esito: "PAGATO",
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.registrati, 0);
    assert.deepEqual(
      r.dati.saltati.map((x) => [x.id, x.motivo]),
      [
        [
          ep.id,
          "Residuo della fattura inferiore all'effetto: verificare con la banca",
        ],
        [es.id, "Fattura stornata"],
      ],
    );
    assert.equal(
      await prisma.pagamento.count({ where: { fatturaId: pagata.id } }),
      1,
    );
    assert.equal(
      await prisma.pagamento.count({ where: { fatturaId: stornata.id } }),
      0,
    );
    for (const id of [ep.id, es.id])
      assert.equal(
        (await prisma.effettoRiba.findUniqueOrThrow({ where: { id } })).stato,
        "PRESENTATO",
      );
  });

  test("без дата: плащането е към падежа, не към деня на натискането", async () => {
    const f = await fattura(await condominio());
    await distinta([f.id]);
    const e = await effettoDi(f.id);
    // Падежът минава: банката кредитира на падежа, офисът отбелязва по-късно.
    const scadenza = new Date("2026-01-31T00:00:00Z");
    await prisma.effettoRiba.update({
      where: { id: e.id },
      data: { scadenza },
    });
    const r = await admin.post<Esiti>("/api/riba/esiti", {
      ids: [e.id],
      esito: "PAGATO",
    });
    assert.equal(r.dati.registrati, 1, JSON.stringify(r.dati));
    const p = await prisma.pagamento.findFirstOrThrow({
      where: { fatturaId: f.id },
    });
    assert.equal(p.data.toISOString(), scadenza.toISOString());
  });

  test("пакет с непознат ефект: другите се записват, непознатият — с причина", async () => {
    const f = await fattura(await condominio());
    await distinta([f.id]);
    const e = await effettoDi(f.id);
    const ignoto = "00000000-0000-4000-8000-000000000000";
    const r = await admin.post<Esiti>("/api/riba/esiti", {
      ids: [e.id, ignoto],
      esito: "INSOLUTO",
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.deepEqual(r.dati, {
      registrati: 1,
      saltati: [{ id: ignoto, motivo: "Effetto non trovato" }],
    });
  });

  test("INSOLUTO → фактурата е отново кандидат, бележката се пази", async () => {
    const f = await fattura(await condominio());
    await distinta([f.id]);
    const e = await effettoDi(f.id);
    const r = await admin.post("/api/riba/esiti", {
      ids: [e.id],
      esito: "INSOLUTO",
      nota: "Conto estinto",
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const dopo = await prisma.effettoRiba.findUniqueOrThrow({
      where: { id: e.id },
    });
    assert.equal(dopo.stato, "INSOLUTO");
    assert.equal(dopo.nota, "Conto estinto");
    assert.ok((await candidati()).righe.some((x) => x.id === f.id));
    assert.equal(
      (await prisma.fattura.findUniqueOrThrow({ where: { id: f.id } }))
        .statoPagamento,
      "NON_PAGATA",
    );
  });
});

describe("достъп и одит", () => {
  test("чужда фирма → 404; RESPONSABILE → 403; веригата е цяла", async () => {
    const f = await fattura(await condominio());
    const d = await distinta([f.id]);
    assert.equal(
      (await estranea.get(`/api/riba/distinte/${d.id}`)).status,
      404,
    );
    assert.equal((await scarica(d.id, estranea)).status, 404);
    const e = await prisma.effettoRiba.findFirstOrThrow({
      where: { distintaId: d.id },
    });
    // Чужд и несъществуващ — еднакво: пропуснат „non trovato“, нищо записано.
    const fuori = await estranea.post<Esiti>("/api/riba/esiti", {
      ids: [e.id],
      esito: "PAGATO",
    });
    assert.deepEqual(fuori.dati, {
      registrati: 0,
      saltati: [{ id: e.id, motivo: "Effetto non trovato" }],
    });
    assert.equal(
      (await prisma.effettoRiba.findUniqueOrThrow({ where: { id: e.id } }))
        .stato,
      "PRESENTATO",
    );
    for (const p of ["/api/riba/candidati", "/api/riba/distinte"])
      assert.equal((await responsabile.get(p)).status, 403, p);
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.status, 200);
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
