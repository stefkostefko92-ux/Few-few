// Подготовка за периодичната проверка — docs/spec/verifica-periodica.md,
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

/** Импиант с назначен техник и следваща проверка след `fra` дни. */
async function impianto(fra: number): Promise<string> {
  const r = await direzione.post<{ id: string }>("/api/impianti", {
    matricola: unico("VP").toUpperCase(),
    marca: "Otis",
    modello: "Gen2",
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  const a = await responsabile.post("/api/assegnazioni", {
    impiantoId: r.dati.id,
    dipendenteId: tecnicoId,
  });
  assert.equal(a.status, 201, JSON.stringify(a.dati));
  const v = await responsabile.post(`/api/impianti/${r.dati.id}/verifiche`, {
    data: giorno(-700),
    esito: "POSITIVO",
    organismo: "Organismo Notificato 0407",
    prossimaVerifica: giorno(fra),
  });
  assert.equal(v.status, 201, JSON.stringify(v.dati));
  return r.dati.id;
}

interface Voce {
  chiave: string;
  esito: string;
  dettaglio: string;
}
interface Riga {
  impianto: { id: string; matricola: string };
  voci: Voce[];
  prontezza: { ok: number; totale: number; pronto: boolean };
}

async function elenco(filtro = ""): Promise<Riga[]> {
  const r = await operatore.get<{ righe: Riga[] }>(
    `/api/verifiche-periodiche${filtro}`,
  );
  assert.equal(r.status, 200, JSON.stringify(r.dati));
  return r.dati.righe;
}

const voce = (r: Riga | undefined, chiave: string) =>
  r?.voci.find((v) => v.chiave === chiave);

async function semestrale(
  impiantoId: string,
  controlli: Record<string, boolean>,
) {
  const o = await direzione.post<{ id: string }>("/api/ordini", {
    oggetto: unico("Semestrale"),
    impiantoId,
  });
  assert.equal(o.status, 201, JSON.stringify(o.dati));
  const r = await tecnico.post(`/api/ordini/${o.dati.id}/rapportini`, {
    descrizione: "Controllo semestrale art. 15 c.4",
    oreLavoro: "1",
    esito: "RISOLTO",
    tipoIntervento: "VERIFICA_SEMESTRALE",
    ...controlli,
  });
  assert.equal(r.status, 201, JSON.stringify(r.dati));
}

const tutti = {
  vParacadute: true,
  vLimitatoreVelocita: true,
  vFuni: true,
  vIsolamentoElettrico: true,
  vMessaTerra: true,
};

describe("списъкът и шестте точки", () => {
  test("до 90 дни — в списъка; след 120 — не", async () => {
    const vicino = await impianto(30);
    const lontano = await impianto(120);
    const righe = await elenco();
    const r = righe.find((x) => x.impianto.id === vicino);
    assert.ok(r, "проверката след 30 дни е в списъка");
    assert.ok(!righe.some((x) => x.impianto.id === lontano));
    assert.equal(voce(r, "data")?.esito, "OK");
    assert.equal(
      voce(r, "verbale")?.esito,
      "MANCA",
      "протоколът не е прикачен",
    );
    assert.equal(voce(r, "semestrale")?.esito, "MANCA");
    assert.equal(voce(r, "assistenza")?.esito, "MANCA");
    assert.equal(r?.prontezza.totale, 6);
    assert.equal(r?.prontezza.pronto, false);
    // Отделен импиант — и извън хоризонта.
    const [solo] = await elenco(`?impianto=${lontano}`);
    assert.equal(solo?.impianto.id, lontano);
    assert.equal(
      (await operatore.get("/api/verifiche-periodiche?impianto=x")).status,
      400,
    );
  });

  test("отворени предписания и 6-месечните проверки", async () => {
    const imp = await impianto(40);
    const v = await responsabile.post(`/api/impianti/${imp}/verifiche`, {
      data: giorno(-100),
      tipo: "STRAORDINARIA",
      esito: "CON_PRESCRIZIONI",
      prescrizioni: "Sostituire la bottoniera di cabina",
      scadenzaPrescrizioni: giorno(20),
      prossimaVerifica: giorno(40),
    });
    assert.equal(v.status, 201, JSON.stringify(v.dati));
    await semestrale(imp, tutti);
    const [r] = await elenco(`?impianto=${imp}`);
    assert.equal(voce(r, "prescrizioni")?.esito, "MANCA");
    assert.match(voce(r, "prescrizioni")?.dettaglio ?? "", /1 prescrizione/);
    assert.equal(voce(r, "semestrale")?.esito, "OK");

    await semestrale(imp, { ...tutti, vFuni: false });
    const [dopo] = await elenco(`?impianto=${imp}`);
    assert.equal(voce(dopo, "semestrale")?.esito, "MANCA");
    assert.match(voce(dopo, "semestrale")?.dettaglio ?? "", /funi/i);
  });
});

describe("техникът за деня на проверката", () => {
  test("ордин с целта, датата и назначения; втори — 409", async () => {
    const imp = await impianto(25);
    const url = `/api/impianti/${imp}/assistenza-verifica`;
    assert.equal((await tecnico.post(url, {})).status, 403);
    const [a, b] = await Promise.all([
      responsabile.post<{ id: string; numero: string }>(url, {}),
      responsabile.post<{ id: string; numero: string }>(url, {}),
    ]);
    assert.deepEqual(
      [a.status, b.status].sort(),
      [201, 409],
      "две натискания — един ордин",
    );
    const creato = a.status === 201 ? a.dati : b.dati;
    const o = await prisma.ordineLavoro.findUniqueOrThrow({
      where: { id: creato.id },
    });
    assert.equal(o.scopo, "ASSISTENZA_VERIFICA");
    assert.equal(o.stato, "EMESSO");
    assert.equal(o.tecnicoId, tecnicoId);
    assert.equal(o.impiantoId, imp);
    assert.equal(o.dataInizio?.toISOString().slice(0, 10), giorno(25));
    assert.match(o.oggetto, /Assistenza alla verifica periodica/);

    const [r] = await elenco(`?impianto=${imp}`);
    assert.equal(voce(r, "assistenza")?.esito, "OK");
    assert.match(voce(r, "assistenza")?.dettaglio ?? "", new RegExp(o.numero));

    // Анулираният не брои — може нов.
    assert.equal(
      (
        await direzione.patch(`/api/ordini/${o.id}/stato`, {
          stato: "ANNULLATO",
        })
      ).status,
      200,
    );
    const [dopo] = await elenco(`?impianto=${imp}`);
    assert.equal(voce(dopo, "assistenza")?.esito, "MANCA");
    const c = await responsabile.post(url, { data: giorno(26) });
    assert.equal(c.status, 201, JSON.stringify(c.dati));
  });

  test("чужд или несъществуващ импиант → 404", async () => {
    assert.equal(
      (
        await responsabile.post(
          `/api/impianti/${randomUUID()}/assistenza-verifica`,
          {},
        )
      ).status,
      404,
    );
  });
});
