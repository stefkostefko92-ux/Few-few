// Одобрение на офертата онлайн — docs/spec/approvazione-preventivo.md,
// критерий 2, през реална база.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { comeRuolo, Sessione, BASE, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { improntaPreventivo, hashChiave } from "../../src/lib/approvazione";

let direzione: Sessione;
let responsabile: Sessione;
let tecnico: Sessione;

after(() => prisma.$disconnect());

before(async () => {
  direzione = await comeRuolo("DIREZIONE");
  responsabile = await comeRuolo("RESPONSABILE");
  tecnico = await comeRuolo("TECNICO");
});

/** Публична заявка — без бисквитки, както от пощата на администратора. */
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

async function preventivo(inviato = true): Promise<string> {
  const p = await direzione.post<{ id: string }>("/api/preventivi", {
    oggetto: unico("Ammodernamento"),
  });
  assert.equal(p.status, 201, JSON.stringify(p.dati));
  assert.equal(
    (
      await direzione.post(`/api/preventivi/${p.dati.id}/voci`, {
        descrizione: "Nuove serrature con contatto di controllo",
        quantita: "4",
        prezzoUnitario: "180,50",
        aliquotaIva: "22",
      })
    ).status,
    201,
  );
  if (inviato)
    assert.equal(
      (
        await direzione.patch(`/api/preventivi/${p.dati.id}/stato`, {
          stato: "INVIATO",
        })
      ).status,
      200,
    );
  return p.dati.id;
}

/** Отпечатъкът, който публичната страница показва. */
async function vista(chiave: string): Promise<string> {
  const r = await pubblica<{ impronta: string }>(
    "GET",
    `/api/approvazioni/${chiave}`,
  );
  assert.match(r.dati.impronta ?? "", /^[0-9a-f]{64}$/);
  return r.dati.impronta;
}

async function link(id: string): Promise<string> {
  const r = await responsabile.post<{ url: string }>(
    `/api/preventivi/${id}/approvazione`,
    {},
  );
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  const chiave = r.dati.url.match(/\/approva\/([A-Za-z0-9_-]{22})$/)?.[1];
  assert.ok(chiave, r.dati.url);
  return chiave;
}

describe("връзката", () => {
  test("само при изпратена оферта; TECNICO не създава; в базата — само отпечатъкът", async () => {
    const bozza = await preventivo(false);
    assert.equal(
      (await responsabile.post(`/api/preventivi/${bozza}/approvazione`, {}))
        .status,
      409,
    );
    const id = await preventivo();
    assert.equal(
      (await tecnico.post(`/api/preventivi/${id}/approvazione`, {})).status,
      403,
    );
    const chiave = await link(id);
    const p = await prisma.preventivo.findUniqueOrThrow({ where: { id } });
    assert.equal(p.approvazioneTokenHash, hashChiave(chiave));
    assert.ok(!JSON.stringify(p).includes(chiave), "ключът не е в базата");
    assert.ok(p.approvazioneScadeAt && p.approvazioneScadeAt > new Date());
  });

  test("публичното четене: съдържанието, без вътрешни ключове", async () => {
    const id = await preventivo();
    const chiave = await link(id);
    const r = await pubblica<{
      valido: boolean;
      numero: string;
      voci: { descrizione: string }[];
      totaleLordo: string;
    }>("GET", `/api/approvazioni/${chiave}`);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.valido, true);
    assert.match(r.dati.numero, /^PRV-/);
    assert.equal(r.dati.voci.length, 1);
    assert.equal(Number(r.dati.totaleLordo), 880.84);
    assert.ok(!JSON.stringify(r.dati).includes(id), "без UUID на офертата");
    assert.equal(
      (await pubblica("GET", `/api/approvazioni/${"x".repeat(22)}`)).status,
      404,
    );
    assert.equal(
      (await pubblica("GET", "/api/approvazioni/corto")).status,
      404,
    );
  });
});

describe("решението", () => {
  test("приемане → APPROVATO, името, верният отпечатък; второ решение → 409", async () => {
    const id = await preventivo();
    const chiave = await link(id);
    const impronta = await vista(chiave);
    assert.equal(
      (
        await pubblica("POST", `/api/approvazioni/${chiave}`, {
          decisione: "APPROVATO",
          nome: "Mario Rossi",
          autorizzato: false,
          impronta,
        })
      ).status,
      400,
      "без декларацията",
    );
    const r = await pubblica("POST", `/api/approvazioni/${chiave}`, {
      decisione: "APPROVATO",
      nome: "Mario Rossi",
      autorizzato: true,
      dataDelibera: "2026-11-20",
      impronta,
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const p = await prisma.preventivo.findUniqueOrThrow({
      where: { id },
      include: { voci: { orderBy: { ordine: "asc" } } },
    });
    assert.equal(p.stato, "APPROVATO");
    assert.equal(p.decisoDa, "Mario Rossi");
    assert.ok(p.decisoAt);
    assert.equal(p.decisioneImpronta, improntaPreventivo(p));
    assert.equal(
      (
        await pubblica("POST", `/api/approvazioni/${chiave}`, {
          decisione: "RIFIUTATO",
          nome: "Altro Nome",
          impronta,
        })
      ).status,
      409,
    );
    // Връзката още показва какво е решено.
    const dopo = await pubblica<{
      valido: boolean;
      stato: string;
      decisoDa: string;
    }>("GET", `/api/approvazioni/${chiave}`);
    assert.equal(dopo.dati.valido, false);
    assert.equal(dopo.dati.stato, "APPROVATO");
    assert.equal(dopo.dati.decisoDa, "Mario Rossi");
  });

  test("отказ с причина; нова връзка обезсилва старата; изтекла — без съдържание", async () => {
    const id = await preventivo();
    const vecchia = await link(id);
    const nuova = await link(id);
    assert.equal(
      (await pubblica("GET", `/api/approvazioni/${vecchia}`)).status,
      404,
    );
    const r = await pubblica("POST", `/api/approvazioni/${nuova}`, {
      decisione: "RIFIUTATO",
      nome: "Mario Rossi",
      nota: "Rinviato all'assemblea di primavera",
      impronta: await vista(nuova),
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    const p = await prisma.preventivo.findUniqueOrThrow({ where: { id } });
    assert.equal(p.stato, "RIFIUTATO");
    assert.equal(p.decisioneNota, "Rinviato all'assemblea di primavera");

    const altro = await preventivo();
    const chiave = await link(altro);
    const vecchiaImpronta = await vista(chiave);
    await prisma.preventivo.update({
      where: { id: altro },
      data: { approvazioneScadeAt: new Date(Date.now() - 1000) },
    });
    const scaduto = await pubblica<Record<string, unknown>>(
      "GET",
      `/api/approvazioni/${chiave}`,
    );
    assert.equal(scaduto.status, 200);
    assert.equal(scaduto.dati.valido, false);
    assert.equal(scaduto.dati.voci, undefined, "без съдържанието");
    assert.equal(
      (
        await pubblica("POST", `/api/approvazioni/${chiave}`, {
          decisione: "APPROVATO",
          nome: "Mario Rossi",
          autorizzato: true,
          impronta: vecchiaImpronta,
        })
      ).status,
      409,
    );
  });

  test("ред, сменен след отварянето на страницата → 409, без решение", async () => {
    const id = await preventivo();
    const chiave = await link(id);
    const impronta = await vista(chiave);
    // Офисът сменя ред, докато администраторът чете (INVIATO е променим).
    assert.equal(
      (
        await direzione.post(`/api/preventivi/${id}/voci`, {
          descrizione: "Manodopera aggiuntiva",
          quantita: "2",
          prezzoUnitario: "45",
          aliquotaIva: "22",
        })
      ).status,
      201,
    );
    const r = await pubblica<{ error: string }>(
      "POST",
      `/api/approvazioni/${chiave}`,
      {
        decisione: "APPROVATO",
        nome: "Mario Rossi",
        autorizzato: true,
        impronta,
      },
    );
    assert.equal(r.status, 409);
    assert.match(r.dati.error, /modificato/);
    assert.equal(
      (await prisma.preventivo.findUniqueOrThrow({ where: { id } })).stato,
      "INVIATO",
    );
    // С новия отпечатък — минава.
    assert.equal(
      (
        await pubblica("POST", `/api/approvazioni/${chiave}`, {
          decisione: "APPROVATO",
          nome: "Mario Rossi",
          autorizzato: true,
          impronta: await vista(chiave),
        })
      ).status,
      200,
    );
  });

  test("ред, сменян В СЪЩИЯ МИГ като решението → 409, не одобрение на невидяното (преглед на #570)", async () => {
    const id = await preventivo();
    const chiave = await link(id);
    const impronta = await vista(chiave);
    // Офисът е по средата на смяна на ред: ключалката на офертата е взета
    // (както в `controllaParent`, voci.ts), редът е сменен, а записът още не е
    // потвърден. Решението идва точно сега — без ключалка преди сверката то
    // вижда СТАРИТЕ редове, отпечатъкът съвпада и минава след потвърждението.
    let решение: Promise<{ status: number; dati: { error?: string } }> | null =
      null;
    await prisma.$transaction(
      async (tx) => {
        await tx.preventivo.updateMany({
          where: { id },
          data: { updatedAt: new Date() },
        });
        await tx.vocePreventivo.updateMany({
          where: { preventivoId: id },
          data: { descrizione: "Serrature di altro modello" },
        });
        решение = pubblica("POST", `/api/approvazioni/${chiave}`, {
          decisione: "APPROVATO",
          nome: "Mario Rossi",
          autorizzato: true,
          impronta,
        });
        await new Promise((ok) => setTimeout(ok, 1500));
      },
      { timeout: 15_000 },
    );
    const r = await решение!;
    assert.equal(r.status, 409, JSON.stringify(r.dati));
    assert.match(r.dati.error ?? "", /modificato/);
    assert.equal(
      (await prisma.preventivo.findUniqueOrThrow({ where: { id } })).stato,
      "INVIATO",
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
