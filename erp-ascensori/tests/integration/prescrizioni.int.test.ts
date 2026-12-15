// Предписанията от проверката стават работа — docs/spec/prescrizioni.md,
// критерий 2, през реална база.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";

let responsabile: Sessione;
let direzione: Sessione;
let operatore: Sessione;
let tecnico: Sessione;
let tecnicoId: string;

after(() => prisma.$disconnect());

const giorno = (delta: number) =>
  new Date(Date.now() + delta * 86_400_000).toISOString().slice(0, 10);

before(async () => {
  responsabile = await comeRuolo("RESPONSABILE");
  direzione = await comeRuolo("DIREZIONE");
  operatore = await comeRuolo("OPERATORE");
  tecnico = await comeRuolo("TECNICO");
  const dip = await direzione.get<{ righe: { id: string; tipo: string }[] }>(
    "/api/dipendenti?size=50",
  );
  tecnicoId = dip.dati.righe.find((d) => d.tipo === "TECNICO")!.id;
});

/** Импиант със свой назначен техник — тестовете не си пречат. */
async function impianto(conTecnico = true): Promise<string> {
  const r = await direzione.post<{ id: string }>("/api/impianti", {
    matricola: unico("PR").toUpperCase(),
    marca: "Kone",
    modello: "MonoSpace 500",
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  if (conTecnico) {
    const a = await responsabile.post("/api/assegnazioni", {
      impiantoId: r.dati.id,
      dipendenteId: tecnicoId,
    });
    assert.equal(a.status, 201, JSON.stringify(a.dati));
  }
  return r.dati.id;
}

interface Verifica {
  id: string;
  ordinePrescrizioniId: string | null;
  prescrizioniRisolteAt: string | null;
}

async function verifica(
  impiantoId: string,
  corpo: Record<string, unknown>,
): Promise<Verifica> {
  const r = await responsabile.post<Verifica>(
    `/api/impianti/${impiantoId}/verifiche`,
    { data: giorno(-1), organismo: "Organismo Notificato 0407", ...corpo },
  );
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati;
}

interface Riga {
  id: string;
  stato: string;
  giorni: number | null;
  ordine: { id: string; numero: string; stato: string } | null;
  puoNuovoOrdine: boolean;
  esitoChiusura: string | null;
}

async function elenco(filtro = "tutte"): Promise<Riga[]> {
  const r = await operatore.get<{ righe: Riga[] }>(
    `/api/prescrizioni?stato=${filtro}`,
  );
  assert.equal(r.status, 200, JSON.stringify(r.dati));
  return r.dati.righe;
}

async function porta(ordineId: string, stati: string[]) {
  for (const stato of stati)
    assert.equal(
      (await direzione.patch(`/api/ordini/${ordineId}/stato`, { stato }))
        .status,
      200,
      stato,
    );
}

describe("запис на проверката (т. 1, 2)", () => {
  test("с предписания → ордин EMESSO със срока и назначения техник", async () => {
    const imp = await impianto();
    const scadenza = giorno(60);
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      numeroVerbale: "VP-2026-0911",
      prescrizioni: "Ripristinare l'illuminazione di emergenza in cabina.",
      scadenzaPrescrizioni: scadenza,
    });
    assert.ok(v.ordinePrescrizioniId, "ординът е свързан");
    const o = await prisma.ordineLavoro.findUnique({
      where: { id: v.ordinePrescrizioniId! },
      include: { storico: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(o?.stato, "EMESSO");
    assert.equal(o?.priorita, "ORDINARIA");
    assert.equal(o?.impiantoId, imp);
    assert.equal(o?.tecnicoId, tecnicoId);
    assert.equal(o?.dataFine?.toISOString().slice(0, 10), scadenza);
    assert.match(o?.oggetto ?? "", /^Prescrizioni verifica del .*VP-2026-0911/);
    assert.match(o?.descrizione ?? "", /illuminazione di emergenza/);
    assert.deepEqual(
      o?.storico.map((s) => s.statoNuovo),
      ["BOZZA", "EMESSO"],
    );
    const riga = (await elenco("aperte")).find((r) => r.id === v.id);
    assert.equal(riga?.stato, "APERTE");
    assert.equal(riga?.giorni, 60);
    assert.equal(riga?.ordine?.numero, o?.numero);
    assert.equal(riga?.puoNuovoOrdine, false);
  });

  test("без срок → 400; „positivo“ и „negativo“ без текст → без ордин", async () => {
    const imp = await impianto(false);
    const r = await responsabile.post<{ error: string }>(
      `/api/impianti/${imp}/verifiche`,
      {
        data: giorno(-1),
        esito: "CON_PRESCRIZIONI",
        prescrizioni: "Sostituire le funi di trazione",
      },
    );
    assert.equal(r.status, 400, JSON.stringify(r.dati));
    const p = await verifica(imp, { esito: "POSITIVO", prescrizioni: "Nota" });
    assert.equal(p.ordinePrescrizioniId, null);
    const n = await verifica(imp, { esito: "NEGATIVO" });
    assert.equal(n.ordinePrescrizioniId, null);
  });

  test("отрицателна с предписания и без назначен техник → URGENTE, без техник", async () => {
    const imp = await impianto(false);
    const v = await verifica(imp, {
      esito: "NEGATIVO",
      prescrizioni: "Sostituire il paracadute della cabina",
      scadenzaPrescrizioni: giorno(90),
    });
    const o = await prisma.ordineLavoro.findUniqueOrThrow({
      where: { id: v.ordinePrescrizioniId! },
    });
    assert.equal(o.priorita, "URGENTE");
    assert.equal(o.tecnicoId, null);
  });
});

describe("приключване (т. 3, 4, 5)", () => {
  test("ординът COMPLETATO изпълнява предписанията", async () => {
    const imp = await impianto();
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Fissare il pannello del tetto di cabina",
      scadenzaPrescrizioni: giorno(10),
    });
    const o = await prisma.ordineLavoro.findUniqueOrThrow({
      where: { id: v.ordinePrescrizioniId! },
    });
    assert.equal(o.priorita, "URGENTE", "до 15 дни");
    await porta(o.id, ["CONFERMATO", "IN_LAVORO", "COMPLETATO"]);
    const dopo = await prisma.verificaImpianto.findUniqueOrThrow({
      where: { id: v.id },
    });
    assert.ok(dopo.prescrizioniRisolteAt);
    assert.equal(dopo.prescrizioniEsito, `Ordine ${o.numero}: Completato`);
    const riga = (await elenco()).find((r) => r.id === v.id);
    assert.equal(riga?.stato, "RISOLTE");
    assert.equal(riga?.esitoChiusura, `Ordine ${o.numero}: Completato`);
    assert.ok(!(await elenco("aperte")).some((r) => r.id === v.id));
  });

  test("оспорен след „Completato“ ордин ги отваря наново (преглед на #570)", async () => {
    const imp = await impianto();
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Sostituire il contatto della porta di piano",
      scadenzaPrescrizioni: giorno(30),
    });
    const o = v.ordinePrescrizioniId!;
    await porta(o, ["CONFERMATO", "IN_LAVORO", "COMPLETATO"]);
    assert.ok(
      (await prisma.verificaImpianto.findUniqueOrThrow({ where: { id: v.id } }))
        .prescrizioniRisolteAt,
    );
    // Администраторът оспорва работата → предписанията не са изпълнени.
    await porta(o, ["CONTESTATO"]);
    const riaperta = (await elenco("aperte")).find((r) => r.id === v.id);
    assert.equal(riaperta?.stato, "APERTE");
    assert.equal(riaperta?.esitoChiusura, null);
    // …и ако ординът падне, може да се роди нов.
    await porta(o, ["ANNULLATO"]);
    const dopo = (await elenco("aperte")).find((r) => r.id === v.id);
    assert.equal(dopo?.puoNuovoOrdine, true);
  });

  test("ръчно приключените не се отварят от оспорване на ордина", async () => {
    const imp = await impianto();
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Ripristinare la segnaletica di piano",
      scadenzaPrescrizioni: giorno(30),
    });
    assert.equal(
      (
        await responsabile.patch(`/api/prescrizioni/${v.id}`, {
          esito: "Eseguite dal condominio",
        })
      ).status,
      200,
    );
    await porta(v.ordinePrescrizioniId!, [
      "CONFERMATO",
      "IN_LAVORO",
      "COMPLETATO",
      "CONTESTATO",
    ]);
    const r = (await elenco()).find((x) => x.id === v.id);
    assert.equal(r?.stato, "RISOLTE");
    assert.equal(r?.esitoChiusura, "Eseguite dal condominio");
  });

  test("анулиран ордин оставя предписанията отворени; нов — един", async () => {
    const imp = await impianto();
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Ripristinare il citofono di cabina",
      scadenzaPrescrizioni: giorno(45),
    });
    // Жив ордин → втори не.
    assert.equal(
      (await responsabile.post(`/api/prescrizioni/${v.id}/ordine`, {})).status,
      409,
    );
    await porta(v.ordinePrescrizioniId!, ["ANNULLATO"]);
    const riga = (await elenco("aperte")).find((r) => r.id === v.id);
    assert.equal(riga?.stato, "APERTE", "анулирането не изпълнява нищо");
    assert.equal(riga?.puoNuovoOrdine, true);

    // TECNICO не ражда ордини за правния статус на уредбата.
    assert.equal(
      (await tecnico.post(`/api/prescrizioni/${v.id}/ordine`, {})).status,
      403,
    );
    const [a, b] = await Promise.all([
      responsabile.post<{ id: string; numero: string }>(
        `/api/prescrizioni/${v.id}/ordine`,
        {},
      ),
      responsabile.post<{ id: string; numero: string }>(
        `/api/prescrizioni/${v.id}/ordine`,
        {},
      ),
    ]);
    assert.deepEqual(
      [a.status, b.status].sort(),
      [201, 409],
      "две едновременни натискания — един ордин",
    );
    const nuovo = a.status === 201 ? a.dati : b.dati;
    const dopo = await prisma.verificaImpianto.findUniqueOrThrow({
      where: { id: v.id },
    });
    assert.equal(dopo.ordinePrescrizioniId, nuovo.id);
    assert.notEqual(nuovo.id, v.ordinePrescrizioniId);
  });

  test("ръчно приключване иска причина и RESPONSABILE+", async () => {
    const imp = await impianto(false);
    const v = await verifica(imp, {
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Illuminazione del locale macchine (a cura del condominio)",
      scadenzaPrescrizioni: giorno(30),
    });
    const url = `/api/prescrizioni/${v.id}`;
    assert.equal((await responsabile.patch(url, {})).status, 400);
    assert.equal(
      (await tecnico.patch(url, { esito: "Eseguite dal condominio" })).status,
      403,
    );
    const r = await responsabile.patch<{ prescrizioniEsito: string }>(url, {
      esito: "Eseguite dal condominio",
    });
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.prescrizioniEsito, "Eseguite dal condominio");
    assert.equal(
      (await responsabile.patch(url, { esito: "Di nuovo" })).status,
      409,
    );
    // Свързаният ордин остава — решава диспечерът.
    const o = await prisma.ordineLavoro.findUniqueOrThrow({
      where: { id: v.ordinePrescrizioniId! },
    });
    assert.equal(o.stato, "EMESSO");
  });

  test("чужда или несъществуваща проверка → 404", async () => {
    const id = randomUUID();
    assert.equal(
      (await responsabile.post(`/api/prescrizioni/${id}/ordine`, {})).status,
      404,
    );
    assert.equal(
      (await responsabile.patch(`/api/prescrizioni/${id}`, { esito: "Fatto" }))
        .status,
      404,
    );
  });
});

describe("следващата проверка и таблото (т. 6, 7)", () => {
  test("просрочените се броят, а новата проверка покрива старите", async () => {
    const imp = await impianto(false);
    const vecchia = await verifica(imp, {
      data: giorno(-400),
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Sostituire i pattini di guida",
      scadenzaPrescrizioni: giorno(-340),
    });
    const riga = (await elenco("aperte")).find((r) => r.id === vecchia.id);
    assert.equal(riga?.stato, "SCADUTE");
    assert.equal(riga?.giorni, -340);
    const d = await operatore.get<{ kpi: { prescrizioniScadute: number } }>(
      "/api/dashboard/stats",
    );
    assert.ok(d.dati.kpi.prescrizioniScadute >= 1);

    await verifica(imp, { data: giorno(0), esito: "POSITIVO" });
    const dopo = await prisma.verificaImpianto.findUniqueOrThrow({
      where: { id: vecchia.id },
    });
    assert.ok(dopo.prescrizioniRisolteAt);
    assert.match(dopo.prescrizioniEsito ?? "", /^Superate dalla verifica del /);
    assert.ok(!(await elenco("aperte")).some((r) => r.id === vecchia.id));
    // Ординът на старата не се пипа.
    const o = await prisma.ordineLavoro.findUniqueOrThrow({
      where: { id: vecchia.ordinePrescrizioniId! },
    });
    assert.equal(o.stato, "EMESSO");

    // Историята се въвежда отзад напред: проверка ПО-СТАРА от вече вписана
    // се ражда покрита и без ордин — иначе въвеждането на архива пълни
    // диспечера с работа отпреди години.
    const storica = await verifica(imp, {
      data: giorno(-200),
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Lubrificare le guide",
      scadenzaPrescrizioni: giorno(-150),
    });
    assert.equal(storica.ordinePrescrizioniId, null);
    assert.ok(storica.prescrizioniRisolteAt);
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
