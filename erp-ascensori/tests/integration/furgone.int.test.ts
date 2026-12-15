// Складът в буса — docs/spec/magazzino-furgone.md, критерий 2, през реална
// база. Своя фирма: бусовете, служителите и артикулите са точно изброими.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let master: Sessione;
let admin: Sessione;
let responsabile: Sessione;
let tecnico: Sessione;
let operatore: Sessione;
let estranea: Sessione;
let tecnicoId: string;
let dipendenteId: string;
let altroDipendenteId: string;
let furgoneId: string;
let altroFurgoneId: string;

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
    const u = await master.post<{ id: string }>("/api/utenti", {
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
    return { s, id: u.dati.id };
  };
  return { id: t.dati.id, utente };
}

async function dipendente(s: Sessione, nome: string) {
  const d = await s.post<{ id: string }>("/api/dipendenti", {
    nome,
    cognome: unico("Furgone"),
    tipo: "TECNICO",
  });
  assert.equal(d.status, 201, JSON.stringify(d.dati));
  return d.dati.id;
}

async function automezzo(s: Sessione, conducenteId: string | null) {
  const a = await s.post<{ id: string }>("/api/automezzi", {
    targa: unico("FG").slice(-7).toUpperCase(),
    marca: "Fiat",
    modello: "Doblò",
    conducenteId,
  });
  assert.equal(a.status, 201, JSON.stringify(a.dati));
  return a.dati.id;
}

before(async () => {
  master = await comeRuolo("MASTER");
  const a = await creaAzienda("furgone");
  admin = (await a.utente("ADMIN")).s;
  responsabile = (await a.utente("RESPONSABILE")).s;
  const t = await a.utente("TECNICO");
  tecnico = t.s;
  tecnicoId = t.id;
  operatore = (await a.utente("OPERATORE")).s;
  dipendenteId = await dipendente(admin, "Giuseppe");
  altroDipendenteId = await dipendente(admin, "Luca");
  furgoneId = await automezzo(admin, dipendenteId);
  altroFurgoneId = await automezzo(admin, altroDipendenteId);
  const l = await admin.put(`/api/utenti/${tecnicoId}`, { dipendenteId });
  assert.equal(l.status, 200, JSON.stringify(l.dati));
  estranea = (await (await creaAzienda("furgone-altra")).utente("ADMIN")).s;
});

async function articolo(centrale: number, extra: Record<string, unknown> = {}) {
  const r = await admin.post<{ id: string; codice: string }>("/api/articoli", {
    codice: unico("ART"),
    nome: "Pulsante di piano",
    ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  if (centrale > 0) {
    const m = await admin.post("/api/movimenti", {
      articoloId: r.dati.id,
      tipo: "ENTRATA",
      quantita: centrale,
    });
    assert.equal(m.status, 201, JSON.stringify(m.dati));
  }
  return r.dati;
}

const centrale = async (id: string) =>
  (await prisma.articoloMagazzino.findUniqueOrThrow({ where: { id } }))
    .quantita;

const nelFurgone = async (articoloId: string, automezzoId = furgoneId) =>
  (
    await prisma.giacenzaAutomezzo.findUnique({
      where: { automezzoId_articoloId: { automezzoId, articoloId } },
    })
  )?.quantita ?? 0;

const trasferisci = (
  s: Sessione,
  articoloId: string,
  quantita: number,
  verso: "CARICO" | "SCARICO",
  automezzoId = furgoneId,
) =>
  s.post<{ trasferimentoId: string; error?: string }>(
    `/api/furgoni/${automezzoId}/trasferimenti`,
    { articoloId, quantita, verso },
  );

describe("трансферите", () => {
  test("carico: централният намалява, бусът расте, две движения с общ ключ", async () => {
    const a = await articolo(10);
    const r = await trasferisci(responsabile, a.id, 4, "CARICO");
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    assert.equal(await centrale(a.id), 6);
    assert.equal(await nelFurgone(a.id), 4);
    const mov = await prisma.movimentoMagazzino.findMany({
      where: { trasferimentoId: r.dati.trasferimentoId },
      orderBy: { tipo: "asc" },
    });
    assert.deepEqual(
      mov.map((m) => [m.tipo, m.automezzoId, m.quantita]),
      [
        ["ENTRATA", furgoneId, 4],
        ["USCITA", null, 4],
      ],
    );
  });

  test("над наличното → 409 без движение; две едновременни → без минус", async () => {
    const a = await articolo(10);
    const troppo = await trasferisci(responsabile, a.id, 11, "CARICO");
    assert.equal(troppo.status, 409);
    assert.match(troppo.dati.error ?? "", /disponibili 10/);
    assert.equal(
      await prisma.movimentoMagazzino.count({
        where: { articoloId: a.id, trasferimentoId: { not: null } },
      }),
      0,
    );
    const due = await Promise.all([
      trasferisci(responsabile, a.id, 6, "CARICO"),
      trasferisci(responsabile, a.id, 6, "CARICO"),
    ]);
    assert.deepEqual(due.map((x) => x.status).sort(), [201, 409]);
    assert.equal(await centrale(a.id), 4);
    assert.equal(await nelFurgone(a.id), 6);
  });

  test("едновременни carico и scarico на същия артикул — без 500, без минус (преглед на C4)", async () => {
    const a = await articolo(40);
    await trasferisci(responsabile, a.id, 20, "CARICO");
    const r = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        trasferisci(responsabile, a.id, 1, i % 2 ? "CARICO" : "SCARICO"),
      ),
    );
    assert.deepEqual(
      r.filter((x) => x.status !== 201).map((x) => [x.status, x.dati]),
      [],
    );
    assert.equal(await centrale(a.id), 20);
    assert.equal(await nelFurgone(a.id), 20);
  });

  test("scarico обратно; над наличното в буса → 409", async () => {
    const a = await articolo(5);
    await trasferisci(responsabile, a.id, 5, "CARICO");
    const r = await trasferisci(responsabile, a.id, 3, "SCARICO");
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    assert.equal(await nelFurgone(a.id), 2);
    assert.equal(await centrale(a.id), 3);
    const troppo = await trasferisci(responsabile, a.id, 3, "SCARICO");
    assert.equal(troppo.status, 409);
    assert.match(troppo.dati.error ?? "", /disponibili 2/);
  });
});

describe("инвентаризацията на буса", () => {
  test("RETTIFICA с разликата; без разлика — нищо; причината е задължителна", async () => {
    const a = await articolo(6);
    await trasferisci(responsabile, a.id, 6, "CARICO");
    const inv = (contato: number, motivo = "Conteggio mensile") =>
      tecnico.post<{ rettifica: number }>(
        `/api/furgoni/${furgoneId}/inventario`,
        { articoloId: a.id, contato, motivo },
      );
    const r = await inv(4);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.rettifica, -2);
    assert.equal(await nelFurgone(a.id), 4);
    const m = await prisma.movimentoMagazzino.findFirstOrThrow({
      where: { articoloId: a.id, tipo: "RETTIFICA" },
    });
    assert.equal(m.quantita, -2);
    assert.equal(m.automezzoId, furgoneId);
    assert.equal(await centrale(a.id), 0, "централният не се пипа");

    const uguale = await inv(4);
    assert.equal(uguale.dati.rettifica, 0);
    assert.equal(
      await prisma.movimentoMagazzino.count({
        where: { articoloId: a.id, tipo: "RETTIFICA" },
      }),
      1,
    );
    assert.equal((await inv(3, "no")).status, 400);
  });

  test("минимумът за буса и „под минимума“ в изгледа", async () => {
    const a = await articolo(3);
    await trasferisci(responsabile, a.id, 1, "CARICO");
    const s = await responsabile.patch(`/api/furgoni/${furgoneId}/soglia`, {
      articoloId: a.id,
      sogliaMinima: 2,
    });
    assert.equal(s.status, 200, JSON.stringify(s.dati));
    const v = await tecnico.get<{
      righe: { articoloId: string; quantita: number; sottoSoglia: boolean }[];
    }>(`/api/furgoni/${furgoneId}`);
    const riga = v.dati.righe.find((x) => x.articoloId === a.id);
    assert.deepEqual(
      { q: riga?.quantita, sotto: riga?.sottoSoglia },
      { q: 1, sotto: true },
    );
  });
});

describe("материалът в рапорта", () => {
  async function rapportino(tecnicoDelRapporto: string) {
    const o = await admin.post<{ id: string }>("/api/ordini", {
      oggetto: unico("OrdFurgone"),
    });
    assert.equal(o.status, 201, JSON.stringify(o.dati));
    const r = await tecnico.post<{ id: string }>(
      `/api/ordini/${o.dati.id}/rapportini`,
      {
        descrizione: "Sostituzione pulsante di piano guasto.",
        oreLavoro: "1",
        tecnicoId: tecnicoDelRapporto,
      },
    );
    assert.equal(r.status, 201, JSON.stringify(r.dati));
    return r.dati.id;
  }
  const materiale = (rap: string, articoloId: string, quantita: number) =>
    tecnico.post<{ id: string; fonte: string | null }>(
      `/api/rapportini/${rap}/materiali`,
      { articoloId, quantita },
    );

  test("техник с бус → от буса; не стига → от централния; изтриване → обратно там", async () => {
    const a = await articolo(10);
    await trasferisci(responsabile, a.id, 3, "CARICO");
    const rap = await rapportino(dipendenteId);
    const dalFurgone = await materiale(rap, a.id, 2);
    assert.equal(dalFurgone.status, 201, JSON.stringify(dalFurgone.dati));
    assert.match(dalFurgone.dati.fonte ?? "", /^Furgone /);
    assert.equal(await nelFurgone(a.id), 1);
    assert.equal(await centrale(a.id), 7);

    const dalMagazzino = await materiale(rap, a.id, 2);
    assert.equal(dalMagazzino.status, 201, JSON.stringify(dalMagazzino.dati));
    assert.equal(dalMagazzino.dati.fonte, null);
    assert.equal(await nelFurgone(a.id), 1);
    assert.equal(await centrale(a.id), 5);

    const via = await tecnico.del(
      `/api/rapportini/${rap}/materiali/${dalFurgone.dati.id}`,
    );
    assert.equal(via.status, 200, JSON.stringify(via.dati));
    const reso = await prisma.movimentoMagazzino.findFirstOrThrow({
      where: { articoloId: a.id, nota: { startsWith: "Reso" } },
    });
    assert.equal(reso.automezzoId, furgoneId);
    assert.match(reso.nota ?? "", /furgone/, "регистърът казва, че е в буса");
    assert.equal(await nelFurgone(a.id), 3, "върнато в буса, не в склада");
    assert.equal(await centrale(a.id), 5);
  });

  test("рапорт на техник без бус → от централния", async () => {
    const senza = await dipendente(admin, "Senza");
    const a = await articolo(4);
    const rap = await rapportino(senza);
    const m = await materiale(rap, a.id, 1);
    assert.equal(m.status, 201, JSON.stringify(m.dati));
    assert.equal(m.dati.fonte, null);
    assert.equal(await centrale(a.id), 3);
  });
});

describe("достъп", () => {
  test("техник не товари чужд бус (403); OPERATORE — не (403); чужда фирма → 404", async () => {
    const a = await articolo(5);
    assert.equal(
      (await trasferisci(tecnico, a.id, 1, "CARICO", altroFurgoneId)).status,
      403,
    );
    assert.equal(
      (await trasferisci(tecnico, a.id, 1, "CARICO")).status,
      201,
      "своя — да",
    );
    assert.equal((await trasferisci(operatore, a.id, 1, "CARICO")).status, 403);
    assert.equal((await trasferisci(estranea, a.id, 1, "CARICO")).status, 404);
    assert.equal((await estranea.get(`/api/furgoni/${furgoneId}`)).status, 404);
  });

  test("акаунт, преместен в друга фирма, губи връзката със служителя (преглед на C4)", async () => {
    const dip = await dipendente(admin, "Trasferito");
    const u = await master.post<{ id: string }>("/api/utenti", {
      email: `${unico("trasf").toLowerCase()}@test.local`,
      password: PASSWORD,
      nome: "Trasf",
      cognome: "Erito",
      ruolo: "TECNICO",
      tenantId: (
        await prisma.dipendente.findUniqueOrThrow({ where: { id: dip } })
      ).tenantId,
      dipendenteId: dip,
    });
    assert.equal(u.status, 201, JSON.stringify(u.dati));
    const altra = await prisma.tenant.create({
      data: {
        slug: unico("trasf").toLowerCase(),
        ragioneSociale: "Altra",
        email: "altra@test.local",
      },
    });
    const sp = await master.put(`/api/utenti/${u.dati.id}`, {
      tenantId: altra.id,
    });
    assert.equal(sp.status, 200, JSON.stringify(sp.dati));
    assert.equal(
      (await prisma.user.findUniqueOrThrow({ where: { id: u.dati.id } }))
        .dipendenteId,
      null,
    );
  });

  test("служител от друга фирма не се свързва с акаунт (422)", async () => {
    const chiave = await estranea.post<{ id: string }>("/api/dipendenti", {
      nome: "Altro",
      cognome: "Esterno",
      tipo: "TECNICO",
    });
    const r = await admin.put(`/api/utenti/${tecnicoId}`, {
      dipendenteId: chiave.dati.id,
    });
    assert.equal(r.status, 422);
  });
});

describe("баркодът и „Il mio furgone“", () => {
  test("един баркод на два артикула → 409, не случаен избор (преглед на C4)", async () => {
    const barcode = `801${Date.now()}`.slice(0, 13);
    await articolo(0, { barcode });
    await articolo(0, { barcode });
    const r = await tecnico.get<{ error: string }>(
      `/api/articoli/barcode/${barcode}`,
    );
    assert.equal(r.status, 409);
    assert.match(r.dati.error, /ambiguo/);
    assert.equal(
      (await tecnico.get(`/api/articoli/barcode/${encodeURIComponent("50%")}`))
        .status,
      404,
      "знак „%“ (Code 39) не дава 500",
    );
  });

  test("баркод → артикулът; по код без оглед на регистъра; чужда фирма → 404", async () => {
    const barcode = `800${Date.now()}`.slice(0, 13);
    const a = await articolo(1, { barcode });
    const r = await tecnico.get<{ id: string }>(
      `/api/articoli/barcode/${barcode}`,
    );
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.id, a.id);
    const perCodice = await tecnico.get<{ id: string }>(
      `/api/articoli/barcode/${encodeURIComponent(a.codice.toLowerCase())}`,
    );
    assert.equal(perCodice.dati.id, a.id);
    assert.equal(
      (await estranea.get(`/api/articoli/barcode/${barcode}`)).status,
      404,
    );
  });

  test("техникът вижда своя бус; акаунт без служител → празно", async () => {
    const a = await articolo(2);
    await trasferisci(responsabile, a.id, 2, "CARICO");
    const mio = await tecnico.get<{
      automezzo: { id: string };
      righe: { articoloId: string; quantita: number }[];
    }>("/api/furgoni/mio");
    assert.equal(mio.status, 200, JSON.stringify(mio.dati));
    assert.equal(mio.dati.automezzo.id, furgoneId);
    assert.equal(
      mio.dati.righe.find((x) => x.articoloId === a.id)?.quantita,
      2,
    );
    // Без бус — състояние, не грешка (табът в менюто не бива да пада).
    const nessuno = await responsabile.get<{ automezzo: null; righe: [] }>(
      "/api/furgoni/mio",
    );
    assert.equal(nessuno.status, 200);
    assert.deepEqual(nessuno.dati, { automezzo: null, righe: [] });
  });

  test("разпределението на артикул: централен и по бусове", async () => {
    const a = await articolo(7);
    await trasferisci(responsabile, a.id, 2, "CARICO");
    const d = await operatore.get<{
      centrale: number;
      furgoni: { automezzoId: string; quantita: number }[];
    }>(`/api/furgoni/giacenze?articoloId=${a.id}`);
    assert.equal(d.status, 200, JSON.stringify(d.dati));
    assert.equal(d.dati.centrale, 5);
    assert.deepEqual(
      d.dati.furgoni.map((x) => [x.automezzoId, x.quantita]),
      [[furgoneId, 2]],
    );
  });

  test("веригата на одита е цяла", async () => {
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.status, 200);
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
