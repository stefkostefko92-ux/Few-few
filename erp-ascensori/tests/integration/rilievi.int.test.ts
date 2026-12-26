// Връзката с Rilievi — docs/spec/rilievi.md, критерий 2, срещу фалшив
// Rilievi на 127.0.0.1:47811 (адресът идва от средата на тестовия сървър).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { RilieviFinto, CHIAVE_OK, type PreventivoFinto } from "./_rilievi";

const finto = new RilieviFinto();
let master: Sessione;
let admin: Sessione;
let operatore: Sessione;
let estranea: Sessione;
let tenantId: string;
let azienda: Awaited<ReturnType<typeof creaAzienda>>;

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
  azienda = await creaAzienda("rilievi");
  tenantId = azienda.id;
  admin = await azienda.utente("ADMIN");
  operatore = await azienda.utente("OPERATORE");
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

/** Версията на картата, каквато Rilievi я връща (`aggiornataIl`). */
const versioneDi = (id: string) =>
  finto.schede.find((s) => s.id === id)!.aggiornataIl;

interface Confronto {
  scheda: { id: string; link: string; aggiornataIl: string };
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
      versioneScheda: versioneDi(id),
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
      {
        schedaId: altra,
        campi: ["portata"],
        versione: i.updatedAt,
        versioneScheda: versioneDi(altra),
      },
    );
    assert.equal(r.status, 422);
    assert.match(r.dati.error, /matricola/);
  });

  test("картата в Rilievi се сменя между сравнението и прилагането → 409, нищо не се записва", async () => {
    const m = unico("RIL-V").toUpperCase();
    const i = await impianto(m);
    const id = scheda(m);
    const c = await operatore.get<Confronto>(`/api/impianti/${i.id}/rilievo`);
    assert.equal(c.status, 200, JSON.stringify(c.dati));
    assert.equal(c.dati.scheda.aggiornataIl, versioneDi(id));
    // Огледът се поправя в Rilievi: човекът е видял 630, сега там е 1000.
    const s = finto.schede.find((x) => x.id === id)!;
    s.campi.portataKg = "1000";
    s.aggiornataIl = new Date(
      Date.parse(s.aggiornataIl) + 60_000,
    ).toISOString();
    const r = await operatore.post<{ error: string }>(
      `/api/impianti/${i.id}/rilievo`,
      {
        schedaId: id,
        campi: ["portata"],
        versione: i.updatedAt,
        versioneScheda: c.dati.scheda.aggiornataIl,
      },
    );
    assert.equal(r.status, 409, JSON.stringify(r.dati));
    assert.match(r.dati.error, /Rilievi/);
    const dopo = await prisma.impianto.findUniqueOrThrow({
      where: { id: i.id },
    });
    assert.equal(dopo.portata, 480, "невидяното не се записва");
  });

  test("точното съвпадение е на втора страница от търсенето — пак се намира", async () => {
    const m = unico("RIL-P").toUpperCase();
    const i = await impianto(m);
    scheda(`${m}9`); // съдържа матрикулата, но не е тя — излиза първа
    const id = scheda(m);
    finto.perPagina = 1;
    try {
      const r = await operatore.get<Confronto>(`/api/impianti/${i.id}/rilievo`);
      assert.equal(r.status, 200, JSON.stringify(r.dati));
      assert.equal(r.dati.scheda?.id, id);
    } finally {
      finto.perPagina = 100;
    }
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
      ["429", /troppe richieste/i],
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

/**
 * Чиста фирма с ключ, импиант и карта в Rilievi: броячите на тавана не се
 * бият с другите тестове. Едно сравнение = 2 заявки (страницата + картата).
 */
async function aziendaConRilievi(etichetta: string) {
  const a = await creaAzienda(etichetta);
  const amm = await a.utente("ADMIN");
  assert.equal(
    (await amm.put("/api/integrazioni/rilievi", { chiave: CHIAVE_OK })).status,
    200,
  );
  const m = unico(`Q-${etichetta}`).toUpperCase();
  const i = await amm.post<Impianto>("/api/impianti", {
    matricola: m,
    marca: "Otis",
    modello: "Gen2",
  });
  assert.equal(i.status, 201, JSON.stringify(i.dati));
  scheda(m);
  return { utente: a.utente, amm, impiantoId: i.dati.id };
}

/** Сравнения до първото 429 (най-много `massimo`): колко са минали. */
async function finoAl429(s: Sessione, impiantoId: string, massimo: number) {
  for (let n = 0; n < massimo; n++) {
    const r = await s.get<{ error?: string }>(
      `/api/impianti/${impiantoId}/rilievo`,
    );
    if (r.status === 429) {
      assert.match(r.dati.error ?? "", /Troppe richieste/);
      return n;
    }
    assert.equal(r.status, 200, JSON.stringify(r.dati));
  }
  return massimo;
}

describe("таваните", () => {
  test("по акаунт: брои всяка заявка към Rilievi, не действието; после и прилагането → 429", async () => {
    const limite = Number(process.env.RATE_LIMIT_RILIEVI);
    const az = await aziendaConRilievi("quota-utente");
    const s = await az.utente("OPERATORE");
    const richieste = finto.richieste;
    assert.equal(await finoAl429(s, az.impiantoId, limite), limite / 2);
    assert.equal(
      finto.richieste - richieste,
      limite,
      "отказът не стига до Rilievi",
    );
    const p = await s.post(`/api/impianti/${az.impiantoId}/rilievo`, {
      schedaId: "abcdefgh",
      campi: ["portata"],
      versione: new Date().toISOString(),
      versioneScheda: null,
    });
    assert.equal(p.status, 429);
    // Друг акаунт на фирмата не е засегнат.
    assert.equal(
      (await az.amm.get(`/api/impianti/${az.impiantoId}/rilievo`)).status,
      200,
    );
  });

  test("по фирма: общият ключ не се изгаря от сбор акаунти; изчерпаният личен не харчи фирмения", async () => {
    const personale = Number(process.env.RATE_LIMIT_RILIEVI);
    const azienda = Number(process.env.RATE_LIMIT_RILIEVI_AZIENDA);
    const az = await aziendaConRilievi("quota-azienda");
    const a = await az.utente("OPERATORE");
    const b = await az.utente("RESPONSABILE");
    assert.equal(await finoAl429(a, az.impiantoId, personale), personale / 2);
    // Отказаният личен опит НЕ се брои за фирмата.
    assert.equal(
      (await a.get(`/api/impianti/${az.impiantoId}/rilievo`)).status,
      429,
    );
    const restoAzienda = (azienda - personale) / 2;
    assert.ok(restoAzienda < personale / 2, "фирменият таван е по-тесен");
    assert.equal(await finoAl429(b, az.impiantoId, personale), restoAzienda);
  });
});

// ─── Етап 2: офертата от Rilievi (docs/spec/rilievi.md, критерий 2) ────────

const FUNE = {
  codice: "FUN-10",
  descrizione: "Fune 10 mm",
  unita: "m",
  quantita: 2505,
  prezzo: 1200,
  sconto: 1000,
  iva: 22,
};
const ORE = {
  codice: null,
  descrizione: "Manodopera",
  unita: "h",
  quantita: 3000,
  prezzo: 4500,
  sconto: 0,
  iva: 22,
};
const oggiRoma = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(
    new Date(),
  );
let numeroOfferta = 0;

function offerta(extra: Partial<PreventivoFinto> = {}): PreventivoFinto {
  numeroOfferta += 1;
  const p: PreventivoFinto = {
    id: `cprv${unico("o")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")}`.padEnd(24, "0"),
    numero: numeroOfferta,
    data: oggiRoma(),
    validitaGiorni: 30,
    stato: "INVIATO",
    statoIl: new Date(Date.now() - 60_000).toISOString(),
    aggiornatoIl: new Date(Date.now() - 60_000).toISOString(),
    cliente: {
      nome: "Condominio Aurora",
      indirizzo: "Via Verdi 3, Milano",
      piva: "01234567890",
      email: "amministrazione@aurora.it",
    },
    oggetto: "Sostituzione funi",
    impianto: "Via Verdi 3",
    scheda: null,
    righe: [FUNE, ORE],
    note: "Lavori in due giorni",
    condizioni: "Pagamento a 30 giorni",
    imponibile: 16205,
    imposta: 3565,
    totale: 19770,
    ...extra,
  };
  finto.preventivi.push(p);
  return p;
}

describe("офертите от Rilievi (етап 2)", () => {
  let az: Awaited<ReturnType<typeof aziendaConRilievi>>;
  let op: Sessione;
  let resp: Sessione;
  let ammId: string;

  before(async () => {
    az = await aziendaConRilievi("offerte");
    op = await az.utente("OPERATORE");
    resp = await az.utente("RESPONSABILE");
    const a = await az.amm.post<{ id: string }>("/api/amministratori", {
      nome: "Studio",
      cognome: "Bianchi",
      partitaIva: "09876543210",
    });
    assert.equal(a.status, 201, JSON.stringify(a.dati));
    ammId = a.dati.id;
  });

  /** Импиант с администратор и карта в Rilievi със същата матрикула (с интервал). */
  async function impiantoConScheda() {
    const m = unico("OFF").toUpperCase();
    const i = await az.amm.post<{ id: string }>("/api/impianti", {
      matricola: m,
      marca: "Otis",
      modello: "Gen2",
      amministratoreId: ammId,
    });
    assert.equal(i.status, 201, JSON.stringify(i.dati));
    const sid = scheda(m);
    return {
      impiantoId: i.dati.id,
      scheda: { id: sid, matricola: m.toLowerCase().replace("-", " -") },
    };
  }

  const importa = (s: Sessione, rilieviId: string) =>
    s.post<{ id: string; numero: string; error?: string }>(
      "/api/preventivi/da-rilievi",
      { rilieviId },
    );

  test("внасяне: Inviato, редовете и сборовете до цент, импиант и администратор по матрикулата, произход, одит", async () => {
    const { impiantoId, scheda: sch } = await impiantoConScheda();
    const P = offerta({ scheda: sch });
    const r = await importa(op, P.id);
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    assert.match(r.dati.numero, /^PRV-\d{4}-\d{4}$/);
    const p = await prisma.preventivo.findUniqueOrThrow({
      where: { id: r.dati.id },
      include: { voci: { orderBy: { ordine: "asc" } } },
    });
    assert.equal(p.stato, "INVIATO");
    assert.deepEqual(
      [p.impiantoId, p.amministratoreId, p.rilieviId, p.rilieviNumero],
      [impiantoId, ammId, P.id, P.numero],
    );
    assert.match(p.rilieviImpronta ?? "", /^[0-9a-f]{64}$/);
    assert.match(p.rilieviImprontaErp ?? "", /^[0-9a-f]{64}$/);
    assert.deepEqual(
      [Number(p.totaleNetto), Number(p.totaleIva), Number(p.totaleLordo)],
      [162.05, 35.65, 197.7],
    );
    assert.deepEqual(
      p.voci.map((v) => [
        v.descrizione,
        Number(v.quantita),
        Number(v.prezzoUnitario),
        Number(v.aliquotaIva),
      ]),
      [
        ["[FUN-10] Fune 10 mm — 2,505 m × 12,00 € − sconto 10 %", 1, 27.05, 22],
        ["Manodopera (h)", 3, 45, 22],
      ],
    );
    assert.equal(p.oggetto, "Sostituzione funi");
    assert.equal(p.descrizione, "Lavori in due giorni");
    assert.equal(p.validitaGiorni, 30);
    assert.match(p.note ?? "", /^Da Rilievi Impianti: preventivo n\. \d+ del /);
    assert.ok(!(p.note ?? "").includes("@"), "без имейла на клиента");
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entita: "preventivi", entitaId: p.id, azione: "CREATE" },
    });
    const d = JSON.stringify(audit.dettagli);
    assert.match(d, /Rilievi/);
    assert.ok(!d.includes("Aurora"), "в одита — без клиента");
  });

  test("без импиант — администраторът по P. IVA, само ако е единствен", async () => {
    const P = offerta({
      cliente: {
        nome: "Studio Bianchi",
        indirizzo: null,
        piva: "IT 09876543210",
        email: null,
      },
    });
    const r = await importa(op, P.id);
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    const p = await prisma.preventivo.findUniqueOrThrow({
      where: { id: r.dati.id },
    });
    assert.deepEqual([p.impiantoId, p.amministratoreId], [null, ammId]);
  });

  test("второ внасяне → 409 с номера; паралелни — точно едно", async () => {
    const P = offerta();
    const r = await Promise.all([1, 2, 3].map(() => importa(op, P.id)));
    assert.deepEqual(
      r.map((x) => x.status).sort(),
      [201, 409, 409],
      JSON.stringify(r.map((x) => x.dati)),
    );
    const creato = r.find((x) => x.status === 201)!;
    for (const x of r.filter((x) => x.status === 409))
      assert.ok(x.dati.error?.includes(creato.dati.numero), x.dati.error);
    assert.equal(
      await prisma.preventivo.count({ where: { rilieviId: P.id } }),
      1,
    );
  });

  test("чернова, отказана, несверими сборове, ред над тавана, ключ без право — ясна грешка, нищо не се записва", async () => {
    const casi: [PreventivoFinto, number, RegExp][] = [
      [offerta({ stato: "BOZZA" }), 404, /non trovato in Rilievi/i],
      [offerta({ stato: "RIFIUTATO" }), 422, /inviati o accettati/],
      [offerta({ totale: 19771 }), 422, /totali non coincidono/],
      [
        offerta({
          righe: [{ ...ORE, prezzo: 100_000_000 }],
          imponibile: 300_000_000,
          imposta: 66_000_000,
          totale: 366_000_000,
        }),
        422,
        /limiti del gestionale/,
      ],
    ];
    for (const [P, status, motivo] of casi) {
      const r = await importa(op, P.id);
      assert.equal(r.status, status, `${P.stato}: ${JSON.stringify(r.dati)}`);
      assert.match(r.dati.error ?? "", motivo);
      assert.equal(
        await prisma.preventivo.count({ where: { rilieviId: P.id } }),
        0,
      );
    }
    finto.ambitoPreventivi = false;
    try {
      const P = offerta();
      const r = await importa(op, P.id);
      assert.equal(r.status, 409);
      assert.match(r.dati.error ?? "", /«Preventivi»/);
      const l = await op.get<{ error: string }>(
        "/api/integrazioni/rilievi/preventivi",
      );
      assert.equal(l.status, 409);
    } finally {
      finto.ambitoPreventivi = true;
    }
  });

  test("списъкът: офертите на картата, кои се внасят и кои вече са внесени", async () => {
    const { scheda: sch } = await impiantoConScheda();
    const a = offerta({ scheda: sch });
    const b = offerta({ scheda: sch, stato: "RIFIUTATO" });
    offerta({ stato: "BOZZA", scheda: sch });
    const imp = await importa(op, a.id);
    assert.equal(imp.status, 201);
    const l = await op.get<{
      preventivi: {
        id: string;
        importabile: boolean;
        importato: { id: string; numero: string } | null;
      }[];
    }>(`/api/integrazioni/rilievi/preventivi?scheda=${sch.id}`);
    assert.equal(l.status, 200, JSON.stringify(l.dati));
    assert.deepEqual(
      l.dati.preventivi
        .map((p) => [p.id, p.importabile, p.importato?.numero ?? null])
        .sort(),
      [
        [a.id, true, imp.dati.numero],
        [b.id, false, null],
      ].sort(),
    );
  });

  test("потвърждение: внесена „Inviato“, приета после в Rilievi → Approvato с доказателството; под RESPONSABILE → 403", async () => {
    const P = offerta();
    const imp = await importa(op, P.id);
    assert.equal(imp.status, 201);
    P.stato = "ACCETTATO";
    P.statoIl = new Date(Date.now() - 5_000).toISOString();
    P.aggiornatoIl = P.statoIl;
    const st = await op.get<{
      stato: string;
      statoIl: string;
      modificatoInRilievi: boolean;
      modificatoQui: boolean;
    }>(`/api/preventivi/${imp.dati.id}/rilievi`);
    assert.equal(st.status, 200, JSON.stringify(st.dati));
    assert.deepEqual(
      [st.dati.stato, st.dati.modificatoInRilievi, st.dati.modificatoQui],
      ["ACCETTATO", false, false],
    );
    const conferma = (s: Sessione, esito: string) =>
      s.post<{ error?: string }>(
        `/api/preventivi/${imp.dati.id}/rilievi/conferma`,
        { esito },
      );
    assert.equal((await conferma(op, "APPROVATO")).status, 403);
    const ok = await conferma(resp, "APPROVATO");
    assert.equal(ok.status, 200, JSON.stringify(ok.dati));
    const p = await prisma.preventivo.findUniqueOrThrow({
      where: { id: imp.dati.id },
    });
    assert.equal(p.stato, "APPROVATO");
    assert.equal(p.decisoDa, "Rilievi Impianti");
    assert.equal(p.decisoAt?.toISOString(), P.statoIl);
    assert.match(p.decisioneNota ?? "", /RESPONSABILE/);
    assert.match(p.decisioneImpronta ?? "", /^[0-9a-f]{64}$/);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entita: "preventivi", entitaId: p.id, azione: "STATE_CHANGE" },
      orderBy: { seq: "desc" },
    });
    assert.match(JSON.stringify(audit.dettagli), /Rilievi/);
    assert.equal((await conferma(resp, "APPROVATO")).status, 409);
    // Одобрената оферта не си сменя заглавието.
    assert.equal(
      (await op.put(`/api/preventivi/${p.id}`, { oggetto: "Altro" })).status,
      409,
    );
  });

  test("пазачите: ръчен преход и връзка за одобрение → 409; върната, променена или изтрита в Rilievi → 409; пипнато заглавие → 409", async () => {
    const P = offerta();
    const imp = await importa(op, P.id);
    assert.equal(imp.status, 201);
    const id = imp.dati.id;
    const conferma = () =>
      resp.post<{ error?: string }>(`/api/preventivi/${id}/rilievi/conferma`, {
        esito: "APPROVATO",
      });
    const manuale = await resp.patch<{ error: string }>(
      `/api/preventivi/${id}/stato`,
      { stato: "APPROVATO" },
    );
    assert.equal(manuale.status, 409);
    assert.match(manuale.dati.error, /Rilievi/);
    const link = await resp.post<{ error: string }>(
      `/api/preventivi/${id}/approvazione`,
      {},
    );
    assert.equal(link.status, 409);
    assert.match(link.dati.error, /Rilievi/);

    // Още „Inviato“ в Rilievi.
    let c = await conferma();
    assert.equal(c.status, 409);
    assert.match(c.dati.error ?? "", /In Rilievi/);

    // Приета, но със сменена цена — не е внесеното.
    P.stato = "ACCETTATO";
    P.righe = [{ ...FUNE, prezzo: 1300 }, ORE];
    c = await conferma();
    assert.equal(c.status, 409);
    assert.match(c.dati.error ?? "", /modificato in Rilievi/);
    P.righe = [FUNE, ORE];

    // Пипнато заглавие в гестионала → 409; върнато както е било → минава.
    assert.equal(
      (await op.put(`/api/preventivi/${id}`, { oggetto: "Funi e pulegge" }))
        .status,
      200,
    );
    c = await conferma();
    assert.equal(c.status, 409);
    assert.match(c.dati.error ?? "", /modificato nel gestionale/);
    assert.equal(
      (await op.put(`/api/preventivi/${id}`, { oggetto: "Sostituzione funi" }))
        .status,
      200,
    );

    // Изтрита в Rilievi.
    finto.preventivi = finto.preventivi.filter((x) => x.id !== P.id);
    const st = await op.get<{ error: string }>(`/api/preventivi/${id}/rilievi`);
    assert.equal(st.status, 409);
    assert.match(st.dati.error, /non è più presente in Rilievi/);
    c = await conferma();
    assert.equal(c.status, 409);
    finto.preventivi.push(P);
    c = await conferma();
    assert.equal(c.status, 200, JSON.stringify(c.dati));
  });

  test("отказ: потвърден отказ → Rifiutato; приета после в Rilievi — внася се наново", async () => {
    const P = offerta();
    const imp = await importa(op, P.id);
    assert.equal(imp.status, 201);
    P.stato = "RIFIUTATO";
    const r = await op.post<{ error?: string }>(
      `/api/preventivi/${imp.dati.id}/rilievi/conferma`,
      { esito: "RIFIUTATO" },
    );
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(
      (
        await prisma.preventivo.findUniqueOrThrow({
          where: { id: imp.dati.id },
        })
      ).stato,
      "RIFIUTATO",
    );
    P.stato = "ACCETTATO";
    const di_nuovo = await importa(op, P.id);
    assert.equal(di_nuovo.status, 201, JSON.stringify(di_nuovo.dati));
    assert.notEqual(di_nuovo.dati.id, imp.dati.id);
  });

  test("ключ само за офертите: сравнението казва, че липсва правото за КАРТИТЕ", async () => {
    finto.ambitoSchede = false;
    try {
      const r = await az.amm.get<{ error: string }>(
        `/api/impianti/${az.impiantoId}/rilievo`,
      );
      assert.equal(r.status, 409);
      assert.match(r.dati.error, /accesso alle schede/);
      assert.match(r.dati.error, /«Schede»/);
    } finally {
      finto.ambitoSchede = true;
    }
  });

  test("Rilievi връща друга оферта от поисканата → 502, нищо не се записва", async () => {
    const P = offerta();
    const altra = offerta();
    finto.sostituisci[P.id] = altra.id;
    try {
      const r = await importa(op, P.id);
      assert.equal(r.status, 502, JSON.stringify(r.dati));
      assert.match(r.dati.error ?? "", /non valida/);
      assert.equal(
        await prisma.preventivo.count({
          where: { rilieviId: { in: [P.id, altra.id] } },
        }),
        0,
      );
    } finally {
      delete finto.sostituisci[P.id];
    }
  });

  test("чужда фирма → 404", async () => {
    const P = offerta();
    const imp = await importa(op, P.id);
    assert.equal(imp.status, 201);
    assert.equal(
      (await estranea.get(`/api/preventivi/${imp.dati.id}/rilievi`)).status,
      404,
    );
    assert.equal(
      (
        await estranea.post(`/api/preventivi/${imp.dati.id}/rilievi/conferma`, {
          esito: "APPROVATO",
        })
      ).status,
      404,
    );
  });
});
