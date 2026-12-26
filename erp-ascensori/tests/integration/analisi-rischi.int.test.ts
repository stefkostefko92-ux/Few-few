// Анализ на рисковете → оферта за модернизация — docs/spec/analisi-rischi.md,
// критерий 2, през реална база.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let tecnico: Sessione;
let responsabile: Sessione;
let operatore: Sessione;
let direzione: Sessione;
let impiantoId: string;
let matricola: string;

after(() => prisma.$disconnect());

before(async () => {
  tecnico = await comeRuolo("TECNICO");
  responsabile = await comeRuolo("RESPONSABILE");
  operatore = await comeRuolo("OPERATORE");
  direzione = await comeRuolo("DIREZIONE");
  matricola = unico("AR").toUpperCase();
  const r = await direzione.post<{ id: string }>("/api/impianti", {
    matricola,
    marca: "Stigler",
    modello: "Fune 1978",
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  impiantoId = r.dati.id;
});

async function nuova(voci: Record<string, unknown>) {
  const r = await tecnico.post<{ id: string }>(
    `/api/impianti/${impiantoId}/analisi-rischi`,
    { voci, note: "Sopralluogo con l'amministratore" },
  );
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati.id;
}

describe("анализът", () => {
  test("запис, четене с обобщение, промяна; непознат код → 400", async () => {
    const id = await nuova({
      "3": { esito: "NON_CONFORME", nota: "Gradino di 3 cm al piano terra" },
      "50a": { esito: "NON_CONFORME" },
      "6": { esito: "CONFORME" },
    });
    assert.equal(
      (
        await tecnico.post(`/api/impianti/${impiantoId}/analisi-rischi`, {
          voci: { "2": { esito: "CONFORME" } },
        })
      ).status,
      400,
    );
    assert.equal(
      (await operatore.get(`/api/impianti/${impiantoId}/analisi-rischi`))
        .status,
      403,
    );
    const l = await tecnico.get<{
      righe: {
        id: string;
        riepilogo: { nonConformi: { A: number; B: number } };
      }[];
    }>(`/api/impianti/${impiantoId}/analisi-rischi`);
    assert.equal(l.status, 200);
    const a = l.dati.righe.find((x) => x.id === id);
    assert.deepEqual(a?.riepilogo.nonConformi, { A: 1, B: 1, C: 0 });

    const u = await tecnico.put(`/api/analisi-rischi/${id}`, {
      voci: {
        "3": { esito: "NON_CONFORME", nota: "Gradino di 3 cm al piano terra" },
        "50a": { esito: "NON_CONFORME" },
        "52": { esito: "NON_CONFORME" },
        "30": { esito: "NON_CONFORME" },
        "6": { esito: "CONFORME" },
      },
      note: "Aggiornata",
    });
    assert.equal(u.status, 200, JSON.stringify(u.dati));
  });

  test("офертата: чернова, редовете по приоритет, нула, свързана; после — замръзва", async () => {
    const id = await nuova({
      "52": { esito: "NON_CONFORME" },
      "50a": { esito: "NON_CONFORME", nota: "Assente" },
      "30": { esito: "NON_CONFORME" },
      "3": { esito: "NON_CONFORME" },
      "1": { esito: "CONFORME" },
    });
    const url = `/api/analisi-rischi/${id}/preventivo`;
    assert.equal((await tecnico.post(url, {})).status, 403);
    const p = await responsabile.post<{ id: string; numero: string }>(url, {});
    assert.equal(p.status, 201, JSON.stringify(p.dati));
    assert.match(p.dati.numero, /^PRV-\d{4}-\d{4}$/);

    const prev = await prisma.preventivo.findUniqueOrThrow({
      where: { id: p.dati.id },
      include: { voci: { orderBy: { ordine: "asc" } } },
    });
    assert.equal(prev.stato, "BOZZA");
    assert.equal(prev.impiantoId, impiantoId);
    assert.equal(Number(prev.totaleLordo), 0);
    assert.match(
      prev.oggetto,
      new RegExp(`^Ammodernamento impianto ${matricola}`),
    );
    assert.match(prev.note ?? "", /prezzi/);
    assert.deepEqual(
      prev.voci.map((v) => v.descrizione.match(/^Rischio n\. (\w+)/)?.[1]),
      ["3", "30", "50a", "52"],
    );
    assert.match(prev.voci[2].descrizione, /\(Assente\)$/);
    const a = await prisma.analisiRischi.findUniqueOrThrow({ where: { id } });
    assert.equal(a.preventivoId, p.dati.id);

    assert.equal((await responsabile.post(url, {})).status, 409);
    assert.equal(
      (
        await tecnico.put(`/api/analisi-rischi/${id}`, {
          voci: { "3": { esito: "CONFORME" } },
        })
      ).status,
      409,
      "анализът, от който е родена офертата, не се пипа",
    );
  });

  test("без несъответствия — без оферта; чужд или несъществуващ → 404", async () => {
    const id = await nuova({ "1": { esito: "CONFORME" } });
    assert.equal(
      (await responsabile.post(`/api/analisi-rischi/${id}/preventivo`, {}))
        .status,
      409,
    );
    const x = randomUUID();
    assert.equal(
      (await tecnico.put(`/api/analisi-rischi/${x}`, { voci: {} })).status,
      404,
    );
    assert.equal(
      (await responsabile.post(`/api/analisi-rischi/${x}/preventivo`, {}))
        .status,
      404,
    );
    assert.equal(
      (await tecnico.get(`/api/impianti/${x}/analisi-rischi`)).status,
      404,
    );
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
