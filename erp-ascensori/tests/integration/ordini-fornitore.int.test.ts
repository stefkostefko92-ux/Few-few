// Поръчки към доставчици — docs/spec/ordini-fornitore.md, критерии 2, през
// реална база. Своя фирма: предложението е по фирма и демото има артикули
// под минимума — с тях числата не биха били точни.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { BASE, comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let master: Sessione;
let admin: Sessione;
let tecnico: Sessione;
let operatore: Sessione;
let estranea: Sessione;
let tenantId: string;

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

before(async () => {
  master = await comeRuolo("MASTER");
  const a = await creaAzienda("forn");
  tenantId = a.id;
  admin = await a.utente("ADMIN");
  tecnico = await a.utente("TECNICO");
  operatore = await a.utente("OPERATORE");
  estranea = await (await creaAzienda("altra")).utente("ADMIN");
});

async function fornitore(s = admin) {
  const f = await s.post<{ id: string }>("/api/fornitori", {
    ragioneSociale: unico("Ricambi"),
    email: "ordini@ricambi.test",
  });
  assert.equal(f.status, 201, JSON.stringify(f.dati));
  return f.dati.id;
}

/** Артикул с наличност, минимум и доставчик. */
async function articolo(
  quantita: number,
  sogliaMinima: number,
  fornitoreId: string | null,
  s = admin,
) {
  const a = await s.post<{ id: string }>("/api/articoli", {
    codice: unico("ART"),
    nome: unico("Fune"),
    sogliaMinima,
    prezzoAcquisto: "6.90",
    fornitoreId,
  });
  assert.equal(a.status, 201, JSON.stringify(a.dati));
  if (quantita > 0) {
    const m = await s.post("/api/movimenti", {
      articoloId: a.dati.id,
      tipo: "ENTRATA",
      quantita,
    });
    assert.equal(m.status, 201, JSON.stringify(m.dati));
  }
  return a.dati.id;
}

const giacenza = async (id: string) =>
  (await prisma.articoloMagazzino.findUniqueOrThrow({ where: { id } }))
    .quantita;

interface Ordine {
  id: string;
  numero: string;
  stato: string;
  totale: string;
  righe: { id: string; quantita: number; quantitaRicevuta: number }[];
}

async function ordine(
  fornitoreId: string,
  righe: {
    articoloId?: string | null;
    descrizione?: string;
    quantita: number;
    prezzoUnitario?: string;
  }[],
) {
  const o = await admin.post<{ id: string; numero: string }>(
    "/api/ordini-fornitore",
    {
      fornitoreId,
      righe: righe.map((r) => ({
        descrizione: r.descrizione ?? "Materiale",
        prezzoUnitario: r.prezzoUnitario ?? "6.90",
        ...r,
      })),
    },
  );
  assert.equal(o.status, 201, JSON.stringify(o.dati));
  return o.dati;
}

const leggi = async (id: string) =>
  (await admin.get<Ordine>(`/api/ordini-fornitore/${id}`)).dati;

const invia = (id: string) =>
  admin.patch(`/api/ordini-fornitore/${id}/stato`, { stato: "INVIATO" });

describe("поръчка и редове (т. 1–2)", () => {
  test("номер OF по фирмата, тотал от редовете (цена до 4 десетични)", async () => {
    const f = await fornitore();
    const o = await ordine(f, [
      { quantita: 1000, prezzoUnitario: "0,0045", descrizione: "Viti M6" },
      { quantita: 3, prezzoUnitario: "7.90" },
    ]);
    assert.match(o.numero, /^OF-\d{4}-\d{4}$/);
    const d = await leggi(o.id);
    assert.equal(d.stato, "BOZZA");
    assert.equal(d.totale, "28.2", "4,50 € + 23,70 €");
  });

  test("редовете се сменят само в чернова; изпратена → 409", async () => {
    const f = await fornitore();
    const o = await ordine(f, [{ quantita: 2 }]);
    const put = await admin.put(`/api/ordini-fornitore/${o.id}`, {
      fornitoreId: f,
      righe: [{ descrizione: "Altro", quantita: 5, prezzoUnitario: "1" }],
    });
    assert.equal(put.status, 200, JSON.stringify(put.dati));
    assert.equal((await leggi(o.id)).righe[0].quantita, 5);
    assert.equal((await invia(o.id)).status, 200);
    const dopo = await admin.put(`/api/ordini-fornitore/${o.id}`, {
      fornitoreId: f,
      righe: [{ descrizione: "Altro", quantita: 9, prezzoUnitario: "1" }],
    });
    assert.equal(dopo.status, 409);
  });

  test("ръчните преходи: PARZIALE/RICEVUTO не се задават; анулирана е финална", async () => {
    const f = await fornitore();
    const o = await ordine(f, [{ quantita: 1 }]);
    assert.equal(
      (
        await admin.patch(`/api/ordini-fornitore/${o.id}/stato`, {
          stato: "RICEVUTO",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await admin.patch(`/api/ordini-fornitore/${o.id}/stato`, {
          stato: "ANNULLATO",
        })
      ).status,
      200,
    );
    assert.equal((await invia(o.id)).status, 409);
  });

  test("неактивен доставчик → 422; чужд доставчик или артикул → 422", async () => {
    const f = await fornitore();
    await admin.put(`/api/fornitori/${f}`, { attivo: false });
    const r = await admin.post("/api/ordini-fornitore", {
      fornitoreId: f,
      righe: [{ descrizione: "X", quantita: 1, prezzoUnitario: "1" }],
    });
    assert.equal(r.status, 422);

    const fAltro = await fornitore(estranea);
    const artAltro = await articolo(0, 0, null, estranea);
    const mio = await fornitore();
    for (const corpo of [
      { fornitoreId: fAltro, righe: [{ descrizione: "X", quantita: 1 }] },
      {
        fornitoreId: mio,
        righe: [{ articoloId: artAltro, descrizione: "X", quantita: 1 }],
      },
    ]) {
      const x = await admin.post("/api/ordini-fornitore", {
        ...corpo,
        righe: corpo.righe.map((r) => ({ ...r, prezzoUnitario: "1" })),
      });
      assert.equal(x.status, 422, JSON.stringify(x.dati));
    }
  });

  test("чужда фирма не вижда поръчката (404)", async () => {
    const f = await fornitore();
    const o = await ordine(f, [{ quantita: 1 }]);
    assert.equal(
      (await estranea.get(`/api/ordini-fornitore/${o.id}`)).status,
      404,
    );
    assert.equal(
      (
        await estranea.post(`/api/ordini-fornitore/${o.id}/ricevi`, {
          righe: [{ rigaId: o.id, quantita: 1 }],
        })
      ).status,
      404,
    );
  });
});

describe("получаване (т. 4–5)", () => {
  test("частично → ENTRATA и PARZIALE; остатъкът → RICEVUTO; редът без артикул не движи склада", async () => {
    const f = await fornitore();
    const art = await articolo(2, 0, f);
    const o = await ordine(f, [
      { articoloId: art, quantita: 10 },
      { descrizione: "Trasporto", quantita: 1, prezzoUnitario: "25" },
    ]);
    await invia(o.id);
    const [rA, rT] = (await leggi(o.id)).righe;

    const p1 = await tecnico.post<{ stato: string; movimenti: number }>(
      `/api/ordini-fornitore/${o.id}/ricevi`,
      { righe: [{ rigaId: rA.id, quantita: 4 }] },
    );
    assert.equal(p1.status, 200, JSON.stringify(p1.dati));
    assert.equal(p1.dati.stato, "PARZIALE");
    assert.equal(p1.dati.movimenti, 1);
    assert.equal(await giacenza(art), 6);
    const mov = await prisma.movimentoMagazzino.findFirst({
      where: { articoloId: art, tipo: "ENTRATA", quantita: 4 },
    });
    assert.match(mov?.nota ?? "", new RegExp(o.numero));

    const p2 = await tecnico.post<{ stato: string; movimenti: number }>(
      `/api/ordini-fornitore/${o.id}/ricevi`,
      {
        righe: [
          { rigaId: rA.id, quantita: 6 },
          { rigaId: rT.id, quantita: 1 },
        ],
      },
    );
    assert.equal(p2.status, 200, JSON.stringify(p2.dati));
    assert.equal(p2.dati.stato, "RICEVUTO");
    assert.equal(p2.dati.movimenti, 1, "транспортът не е склад");
    assert.equal(await giacenza(art), 12);
    // Получена поръчка не се анулира и не се получава пак.
    assert.equal(
      (
        await admin.patch(`/api/ordini-fornitore/${o.id}/stato`, {
          stato: "ANNULLATO",
        })
      ).status,
      409,
    );
  });

  test("повече от поръчаното → 422 без движение; чернова → 409", async () => {
    const f = await fornitore();
    const art = await articolo(0, 0, f);
    const o = await ordine(f, [{ articoloId: art, quantita: 3 }]);
    const [r] = (await leggi(o.id)).righe;
    const bozza = await tecnico.post(`/api/ordini-fornitore/${o.id}/ricevi`, {
      righe: [{ rigaId: r.id, quantita: 1 }],
    });
    assert.equal(bozza.status, 409);
    await invia(o.id);
    const troppo = await tecnico.post<{ error: string }>(
      `/api/ordini-fornitore/${o.id}/ricevi`,
      { righe: [{ rigaId: r.id, quantita: 4 }] },
    );
    assert.equal(troppo.status, 422);
    assert.match(troppo.dati.error, /restano 3/);
    assert.equal(await giacenza(art), 0);
    assert.equal(
      await prisma.movimentoMagazzino.count({ where: { articoloId: art } }),
      0,
    );
  });

  test("две едновременни получавания на целия остатък → едното минава", async () => {
    const f = await fornitore();
    const art = await articolo(0, 0, f);
    const o = await ordine(f, [{ articoloId: art, quantita: 5 }]);
    await invia(o.id);
    const [r] = (await leggi(o.id)).righe;
    const corpo = { righe: [{ rigaId: r.id, quantita: 5 }] };
    const esiti = await Promise.all([
      tecnico.post(`/api/ordini-fornitore/${o.id}/ricevi`, corpo),
      admin.post(`/api/ordini-fornitore/${o.id}/ricevi`, corpo),
    ]);
    assert.deepEqual(
      esiti.map((e) => e.status).sort(),
      [200, 409],
      JSON.stringify(esiti.map((e) => e.dati)),
    );
    assert.equal(await giacenza(art), 5, "складът — веднъж");
  });

  test("TECNICO получава, но не създава поръчка; OPERATORE само чете", async () => {
    const f = await fornitore();
    for (const s of [tecnico, operatore]) {
      const r = await s.post("/api/ordini-fornitore", {
        fornitoreId: f,
        righe: [{ descrizione: "X", quantita: 1, prezzoUnitario: "1" }],
      });
      assert.equal(r.status, 403);
    }
    assert.equal((await operatore.get("/api/ordini-fornitore")).status, 200);
    const o = await ordine(f, [{ quantita: 1 }]);
    await invia(o.id);
    const [r] = (await leggi(o.id)).righe;
    assert.equal(
      (
        await operatore.post(`/api/ordini-fornitore/${o.id}/ricevi`, {
          righe: [{ rigaId: r.id, quantita: 1 }],
        })
      ).status,
      403,
    );
    assert.equal(
      (await tecnico.post("/api/fornitori", { ragioneSociale: "No" })).status,
      403,
    );
  });
});

describe("предложение (т. 3)", () => {
  test("под минимума, по доставчик, без вече поръчаното; второ натискане — нищо", async () => {
    const f = await fornitore();
    // 2×10 − 4 = 16
    const a = await articolo(4, 10, f);
    // над минимума
    await articolo(10, 5, f);
    // без доставчик: в предложението, но не в черновите
    const senza = await articolo(0, 2, null);

    const p = await admin.get<
      {
        fornitore: { id: string } | null;
        righe: { articoloId: string; quantita: number }[];
      }[]
    >("/api/ordini-fornitore/proposta");
    assert.equal(p.status, 200, JSON.stringify(p.dati));
    const mio = p.dati.find((g) => g.fornitore?.id === f);
    assert.deepEqual(
      mio?.righe.map((r) => [r.articoloId, r.quantita]),
      [[a, 16]],
    );
    assert.ok(
      p.dati
        .find((g) => g.fornitore === null)
        ?.righe.some((r) => r.articoloId === senza),
    );

    const c = await admin.post<{
      creati: { id: string; numero: string }[];
      senzaFornitore: number;
    }>("/api/ordini-fornitore/proposta");
    assert.equal(c.status, 201, JSON.stringify(c.dati));
    assert.equal(c.dati.creati.length, 1, "една чернова — един доставчик");
    assert.ok(c.dati.senzaFornitore >= 1);
    const bozza = await prisma.ordineFornitore.findFirstOrThrow({
      where: { fornitoreId: f, tenantId },
      include: { righe: true },
    });
    assert.deepEqual(
      bozza.righe.map((r) => [
        r.articoloId,
        r.quantita,
        String(r.prezzoUnitario),
      ]),
      [[a, 16, "6.9"]],
    );

    // Вече в чернова → поръчаното се изважда, второ натискане не дублира.
    const ancora = await admin.post<{ creati: unknown[] }>(
      "/api/ordini-fornitore/proposta",
    );
    assert.equal(
      await prisma.ordineFornitore.count({ where: { fornitoreId: f } }),
      1,
    );
    assert.ok(Array.isArray(ancora.dati.creati));
    assert.equal(
      (await tecnico.get("/api/ordini-fornitore/proposta")).status,
      403,
    );
  });
});

describe("импорт", () => {
  test("доставчиците се внасят от CSV (ADMIN), в своята фирма", async () => {
    const nome = unico("Importato");
    const r = await admin.post<{ importate: number }>("/api/import", {
      entita: "fornitori",
      righe: [{ ragioneSociale: nome, partitaIva: "01234567890" }],
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.importate, 1);
    const f = await prisma.fornitore.findFirstOrThrow({
      where: { ragioneSociale: nome },
    });
    assert.equal(f.tenantId, tenantId);
  });
});

describe("документът и одитът", () => {
  test("PDF за доставчика; веригата на одита остава цяла", async () => {
    const f = await fornitore();
    const o = await ordine(f, [{ quantita: 2 }]);
    const pdf = await fetch(`${BASE}/api/ordini-fornitore/${o.id}/pdf`, {
      headers: { Cookie: admin.cookieHeader() },
    });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get("content-type"), "application/pdf");
    const v = await admin.post<{ integro: boolean }>("/api/audit/verifica", {
      limite: 2000,
    });
    assert.equal(v.status, 200);
    assert.equal(v.dati.integro, true, JSON.stringify(v.dati));
  });
});
