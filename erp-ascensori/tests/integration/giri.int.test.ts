// Обиколки по зони през реална база — docs/spec/giri.md, критерий 2.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let direzione: Sessione;
let tecnico: Sessione;
let comune: string;
let mese: string;
let tecnici: string[];
const ordini: string[] = [];

after(() => prisma.$disconnect());

before(async () => {
  direzione = await comeRuolo("DIREZIONE");
  tecnico = await comeRuolo("TECNICO");
  // Своя община — зоната на теста не се смесва с други файлове.
  comune = unico("Comune").replace(/[^A-Za-z]/g, "");
  const imp = await direzione.post<{ id: string }>("/api/impianti", {
    matricola: unico("GIRO").toUpperCase(),
    marca: "Schindler",
    modello: "3300",
    comune,
    indirizzo: "Via Garibaldi 3",
  });
  assert.equal(imp.status, 201, JSON.stringify(imp.dati));
  const d = new Date();
  const primo = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 10, 8),
  );
  mese = primo.toISOString().slice(0, 7);
  const dip = await direzione.get<{ righe: { id: string; tipo: string }[] }>(
    "/api/dipendenti?size=50",
  );
  tecnici = dip.dati.righe.filter((x) => x.tipo === "TECNICO").map((x) => x.id);
  assert.ok(tecnici.length >= 2);
  for (const [i, tecnicoId] of [null, null, tecnici[1]].entries()) {
    const o = await direzione.post<{ id: string }>("/api/ordini", {
      oggetto: unico("Visita"),
      impiantoId: imp.dati.id,
      dataInizio: new Date(primo.getTime() + i * 86_400_000).toISOString(),
      ...(tecnicoId ? { tecnicoId } : {}),
    });
    assert.equal(o.status, 201, JSON.stringify(o.dati));
    ordini.push(o.dati.id);
  }
});

interface Risposta {
  zone: {
    zona: string;
    daAssegnare: number;
    percorsi: string[];
    visite: {
      id: string;
      tecnicoId: string | null;
      indirizzo: string | null;
    }[];
  }[];
}

const zonaMia = (r: Risposta) => r.zone.find((z) => z.zona === comune);

describe("обиколки по зони", () => {
  test("месецът: отворените ордини с импиант, по зона, с маршрут", async () => {
    const r = await direzione.get<Risposta>(`/api/giri?mese=${mese}`);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const z = zonaMia(r.dati);
    assert.ok(z, "зоната на общината");
    assert.equal(z.visite.length, 3);
    assert.equal(z.daAssegnare, 2);
    assert.equal(z.visite[0].indirizzo, `Via Garibaldi 3, ${comune}`);
    assert.match(z.percorsi[0], /^https:\/\/www\.google\.com\/maps\/dir\//);
    // Техникът също вижда обиколките (своите и на колегите).
    assert.equal((await tecnico.get(`/api/giri?mese=${mese}`)).status, 200);
    assert.equal((await direzione.get("/api/giri?mese=2026-13")).status, 400);
  });

  test("разпределяне на зона: само неразпределените, после всички", async () => {
    const a = await direzione.post<{ aggiornati: number }>(
      "/api/giri/assegna",
      {
        ordineIds: ordini,
        tecnicoId: tecnici[0],
      },
    );
    assert.equal(a.status, 200, JSON.stringify(a.dati));
    assert.equal(a.dati.aggiornati, 2, "разпределеният не се пипа");
    const dopo = await prisma.ordineLavoro.findMany({
      where: { id: { in: ordini } },
      select: { tecnicoId: true },
    });
    assert.equal(dopo.filter((o) => o.tecnicoId === tecnici[0]).length, 2);
    assert.equal(dopo.filter((o) => o.tecnicoId === tecnici[1]).length, 1);

    const tutti = await direzione.post<{ aggiornati: number }>(
      "/api/giri/assegna",
      {
        ordineIds: ordini,
        tecnicoId: tecnici[0],
        ancheAssegnati: true,
      },
    );
    assert.equal(tutti.dati.aggiornati, 3);
  });

  test("чужд техник → 422; TECNICO не разпределя", async () => {
    assert.equal(
      (
        await direzione.post("/api/giri/assegna", {
          ordineIds: ordini,
          tecnicoId: randomUUID(),
        })
      ).status,
      422,
    );
    assert.equal(
      (
        await tecnico.post("/api/giri/assegna", {
          ordineIds: ordini,
          tecnicoId: tecnici[0],
        })
      ).status,
      403,
    );
  });
});
