// Ранно предупреждение за чести повреди — docs/spec/guasti-ricorrenti.md,
// критерий 2, през реална база.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let operatore: Sessione;
let direzione: Sessione;
let tecnico: Sessione;

after(() => prisma.$disconnect());

before(async () => {
  operatore = await comeRuolo("OPERATORE");
  direzione = await comeRuolo("DIREZIONE");
  tecnico = await comeRuolo("TECNICO");
});

async function impianto(): Promise<string> {
  const r = await direzione.post<{ id: string }>("/api/impianti", {
    matricola: unico("GU").toUpperCase(),
    marca: "Schindler",
    modello: "3300",
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati.id;
}

async function chiamata(
  impiantoId: string,
  tipo = "GUASTO_FERMO",
): Promise<string> {
  const r = await operatore.post<{ id: string }>("/api/chiamate", {
    canale: "TELEFONO",
    tipo,
    impiantoId,
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati.id;
}

async function rapporto(ordineId: string, tipoIntervento: string) {
  const r = await tecnico.post(`/api/ordini/${ordineId}/rapportini`, {
    descrizione: "Intervento di ripristino dopo il blocco",
    oreLavoro: "1",
    esito: "RISOLTO",
    tipoIntervento,
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
}

interface Riga {
  impianto: { id: string; matricola: string };
  livello: string;
  guasti: number;
  persone: number;
  spiegazione: string;
  eventi: { riferimento: string }[];
}

async function segnali(filtro = ""): Promise<Riga[]> {
  const r = await operatore.get<{ righe: Riga[] }>(`/api/guasti${filtro}`);
  assert.equal(r.status, 200, JSON.stringify(r.dati));
  return r.dati.righe;
}

describe("чести повреди", () => {
  test("три повиквания → внимание; анулираното и „altro“ не се броят", async () => {
    const imp = await impianto();
    for (let i = 0; i < 3; i++) await chiamata(imp);
    await chiamata(imp, "ALTRO");
    const annullata = await chiamata(imp);
    assert.equal(
      (
        await operatore.patch(`/api/chiamate/${annullata}/stato`, {
          stato: "ANNULLATA",
          esito: "Doppione",
        })
      ).status,
      200,
    );
    const r = (await segnali()).find((x) => x.impianto.id === imp);
    assert.equal(r?.livello, "ATTENZIONE");
    assert.equal(r?.guasti, 3);
    assert.match(r?.spiegazione ?? "", /^3 guasti in 90 giorni; ultimo il /);
    // Филтърът по импиант — за картата му.
    const solo = await segnali(`?impianto=${imp}`);
    assert.deepEqual(
      solo.map((x) => x.impianto.id),
      [imp],
    );
    assert.equal((await operatore.get("/api/guasti?impianto=x")).status, 400);
  });

  test("двама затворени хора → критично", async () => {
    const imp = await impianto();
    await chiamata(imp, "PERSONA_BLOCCATA");
    await chiamata(imp, "PERSONA_BLOCCATA");
    const [r] = await segnali(`?impianto=${imp}`);
    assert.equal(r?.livello, "CRITICO");
    assert.equal(r?.persone, 2);
  });

  test("рапорт „riparazione“ по ордин без повикване се брои; ордин от повикване — веднъж", async () => {
    const imp = await impianto();
    // Ордин на ръка (без повикване) с ремонт.
    const o = await direzione.post<{ id: string }>("/api/ordini", {
      oggetto: unico("Riparazione"),
      impiantoId: imp,
    });
    assert.equal(o.status, 201, JSON.stringify(o.dati));
    await rapporto(o.dati.id, "RIPARAZIONE");
    await rapporto(o.dati.id, "RIPARAZIONE");
    // Повикване → ордин → рапорт „emergenza“: една повреда, не две.
    const c = await chiamata(imp);
    const oc = await operatore.post<{ id: string }>(
      `/api/chiamate/${c}/ordine`,
      {},
    );
    assert.equal(oc.status, 201, JSON.stringify(oc.dati));
    await rapporto(oc.dati.id, "EMERGENZA");
    assert.deepEqual(await segnali(`?impianto=${imp}`), [], "две повреди");

    await chiamata(imp);
    const [r] = await segnali(`?impianto=${imp}`);
    assert.equal(r?.guasti, 3);
    assert.equal(r?.livello, "ATTENZIONE");
  });

  test("таблото ги брои; клиентът не ги вижда", async () => {
    const d = await operatore.get<{
      kpi: { guastiRicorrenti: number; guastiCritici: number };
    }>("/api/dashboard/stats");
    assert.equal(d.status, 200);
    assert.ok(d.dati.kpi.guastiRicorrenti >= 3);
    assert.ok(d.dati.kpi.guastiCritici >= 1);
    const cliente = new Sessione();
    assert.equal(await cliente.entra("cliente@erp-ascensori.local"), 200);
    assert.equal((await cliente.get("/api/guasti")).status, 403);
  });
});
