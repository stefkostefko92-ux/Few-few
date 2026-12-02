// „Firma e conferma“ — отпечатък, подписи и печат (docs/spec/rapporto-intervento.md, т. 1–10).

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comeRuolo, Sessione, PASSWORD, unico } from "./_client";
import { firma, nuovaFirma } from "./_firma";
import { prisma } from "../../src/lib/prisma";
import {
  contenutoDaRiga,
  improntaContenuto,
  type Istantanea,
  type RigaRapporto,
} from "../../src/lib/rapporto/impronta";

let master: Sessione;
let tecnico: Sessione;
let ordineId: string;

after(() => prisma.$disconnect());

// ── Помощни ────────────────────────────────────────────────────────────────

interface Anteprima {
  rapportino: RigaRapporto & { updatedAt: string; numero: string };
  istantanea: Istantanea;
  impronta: string;
  statoSigillo: string | null;
  firmaDisattivata: string | null;
}

async function creaRapportino(
  s: Sessione = tecnico,
  ordine = ordineId,
  extra: Record<string, unknown> = {},
) {
  const r = await s.post<{ id: string; numero: string }>(
    `/api/ordini/${ordine}/rapportini`,
    {
      descrizione: "Sostituita la serratura del piano 3.",
      oreLavoro: "1,5",
      esito: "RISOLTO",
      segnalato: "Porta del piano 3 non si chiude",
      statoArrivo: "FERMO",
      lavori: [
        {
          parte: "portePiano",
          azione: "sostituzione",
          descrizione: "Serratura piano 3",
          quantita: "1",
        },
      ],
      statoPartenza: "IN_SERVIZIO",
      proveFunzionamento: true,
      oraArrivo: "09:10",
      oraFine: "11:45",
      noteCliente: "Consigliata la revisione delle altre serrature.",
      vPorteSerrature: true,
      ...extra,
    },
  );
  assert.equal(r.status, 201, JSON.stringify(r.dati));
  return r.dati;
}

/** Каквото прави браузърът: чете прегледа и смята отпечатъка САМ, с ролята, която човекът е написал. */
async function anteprima(id: string, ruolo: string | null, s = tecnico) {
  const a = await s.get<Anteprima>(`/api/rapportini/${id}/conferma`);
  assert.equal(a.status, 200, JSON.stringify(a.dati));
  const istantanea = { ...a.dati.istantanea, ruoloFirmatario: ruolo };
  return {
    ...a.dati,
    improntaLocale: await improntaContenuto(
      contenutoDaRiga(a.dati.rapportino, istantanea),
    ),
  };
}

async function conferma(
  id: string,
  o: {
    ruolo?: string | null;
    firmaTecnico?: string;
    firmaCliente?: string;
    impronta?: string;
    updatedAt?: string | null;
    s?: Sessione;
  } = {},
) {
  const s = o.s ?? tecnico;
  const ruolo = o.ruolo === undefined ? "Amministratore" : o.ruolo;
  const a = await anteprima(id, ruolo, s);
  const corpo = {
    impronta: o.impronta ?? a.improntaLocale,
    updatedAt: o.updatedAt === undefined ? a.rapportino.updatedAt : o.updatedAt,
    firmaTecnico: o.firmaTecnico ?? nuovaFirma(),
    firmaTecnicoNome: "Luca Bianchi",
    firmaCliente: o.firmaCliente ?? nuovaFirma(),
    firmatarioNome: "Anna Neri",
    firmatarioRuolo: ruolo,
  };
  const r = await s.post<{
    error?: string;
    codice?: string;
    impronta?: string;
    replay?: boolean;
    confermatoAt?: string;
  }>(`/api/rapportini/${id}/conferma`, corpo);
  return { r, corpo };
}

/** Текстът на PDF-а, както го вижда човекът (poppler). */
async function testoPdf(id: string): Promise<string> {
  const res = await fetch(
    `${process.env.TEST_BASE_URL ?? "http://127.0.0.1:3021"}/api/rapportini/${id}/pdf`,
    { headers: { Cookie: tecnico.cookieHeader() } },
  );
  assert.equal(res.status, 200);
  const dir = mkdtempSync(join(tmpdir(), "rap-"));
  const f = join(dir, "r.pdf");
  writeFileSync(f, Buffer.from(await res.arrayBuffer()));
  return execFileSync("pdftotext", ["-raw", f, "-"], { encoding: "utf8" });
}

before(async () => {
  master = await comeRuolo("MASTER");
  tecnico = await comeRuolo("TECNICO");
  const o = await master.post<{ id: string }>("/api/ordini", {
    oggetto: unico("OrdConferma"),
  });
  assert.equal(o.status, 201);
  ordineId = o.dati.id;
});

describe("firma e conferma", () => {
  test("il browser e il server calcolano la stessa impronta; la firma è attiva", async () => {
    const { id } = await creaRapportino();
    const a = await anteprima(id, null);
    assert.equal(a.improntaLocale, a.impronta);
    assert.equal(a.firmaDisattivata, null);
    assert.equal(a.statoSigillo, null);
  });

  test("conferma: sigillo valido, istantanea, PDF; il ripetere con le stesse firme dà 200", async () => {
    const { id } = await creaRapportino();
    const { r, corpo } = await conferma(id);
    assert.equal(r.status, 200, JSON.stringify(r.dati));
    assert.equal(r.dati.impronta, corpo.impronta);
    assert.equal(r.dati.replay, false);

    const g = await tecnico.get<{
      statoSigillo: string;
      confermatoAt: string;
      istantanea: Istantanea;
      firmatoAt: string;
    }>(`/api/rapportini/${id}`);
    assert.equal(g.dati.statoSigillo, "valido");
    assert.equal(g.dati.firmatoAt, g.dati.confermatoAt);
    assert.equal(g.dati.istantanea.ruoloFirmatario, "Amministratore");

    const pdf = await tecnico.richiesta("GET", `/api/rapportini/${id}/pdf`);
    assert.equal(pdf.status, 200);

    // Загубен отговор: опашката праща същото — 200, нищо ново.
    const ripeti = await tecnico.post<{ replay: boolean }>(
      `/api/rapportini/${id}/conferma`,
      corpo,
    );
    assert.equal(ripeti.status, 200, JSON.stringify(ripeti.dati));
    assert.equal(ripeti.dati.replay, true);

    // Друг подпис върху потвърден → 409; промяна и материали → 409.
    const altra = await tecnico.post(`/api/rapportini/${id}/conferma`, {
      ...corpo,
      firmaCliente: nuovaFirma(),
    });
    assert.equal(altra.status, 409);
    assert.equal(
      (await tecnico.put(`/api/rapportini/${id}`, { descrizione: "Altro" }))
        .status,
      409,
    );
  });

  test("impronta diversa → 422 impronta_diversa; versione vecchia → 409; nulla viene scritto", async () => {
    const { id } = await creaRapportino();
    const diversa = await conferma(id, { impronta: "0".repeat(64) });
    assert.equal(diversa.r.status, 422, JSON.stringify(diversa.r.dati));
    assert.equal(diversa.r.dati.codice, "impronta_diversa");

    // Ролята е в снимката: друга роля от показаната → друг отпечатък.
    const a = await anteprima(id, "Condomino");
    const ruoloCambiato = await tecnico.post<{ codice?: string }>(
      `/api/rapportini/${id}/conferma`,
      {
        impronta: a.improntaLocale,
        firmaTecnico: nuovaFirma(),
        firmaTecnicoNome: "Luca Bianchi",
        firmaCliente: nuovaFirma(),
        firmatarioNome: "Anna Neri",
        firmatarioRuolo: "Amministratore",
      },
    );
    assert.equal(ruoloCambiato.status, 422);
    assert.equal(ruoloCambiato.dati.codice, "impronta_diversa");

    const vecchia = await conferma(id, {
      updatedAt: "2020-01-01T00:00:00.000Z",
    });
    assert.equal(vecchia.r.status, 409, JSON.stringify(vecchia.r.dati));

    const riga = await prisma.rapportino.findUniqueOrThrow({ where: { id } });
    assert.equal(riga.confermatoAt, null);
    assert.equal(riga.firmaClienteHash, null);
  });

  test("senza stato alla partenza non si firma (422)", async () => {
    const { id } = await creaRapportino(tecnico, ordineId, {
      statoPartenza: null,
    });
    const { r } = await conferma(id);
    assert.equal(r.status, 422, JSON.stringify(r.dati));
    assert.match(String(r.dati.error), /partenza/);
  });

  test("firma già usata: uguali nei due campi, già su un altro rapporto, o lo stesso tratto ricodificato", async () => {
    const usata = nuovaFirma();
    const uguali = await conferma((await creaRapportino()).id, {
      firmaTecnico: usata,
      firmaCliente: usata,
    });
    assert.equal(uguali.r.status, 422);
    assert.match(String(uguali.r.dati.error), /già usata/);

    const prima = await conferma((await creaRapportino()).id, {
      firmaCliente: usata,
    });
    assert.equal(prima.r.status, 200, JSON.stringify(prima.r.dati));

    const r = await conferma((await creaRapportino()).id, {
      firmaTecnico: usata,
    });
    assert.equal(r.r.status, 422, JSON.stringify(r.r.dati));
    assert.equal(r.r.dati.error, "Firma già usata: far firmare di nuovo");
  });

  test("lo stesso tratto con altra compressione e metadati è la stessa firma", async () => {
    const s = Math.floor(Math.random() * 1e9);
    const ok = await conferma((await creaRapportino()).id, {
      firmaCliente: firma(s),
    });
    assert.equal(ok.r.status, 200, JSON.stringify(ok.r.dati));
    const ricodificata = firma(s, { livello: 9, testo: "ricodificata" });
    assert.notEqual(ricodificata, firma(s));
    const r = await conferma((await creaRapportino()).id, {
      firmaCliente: ricodificata,
    });
    assert.equal(r.r.status, 422, JSON.stringify(r.r.dati));
  });

  test("una firma non PNG, PNG solo di nome o senza tratto → 400", async () => {
    const { id } = await creaRapportino();
    const soloMagico = `data:image/png;base64,${Buffer.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...new Array(400).fill(0x42),
    ]).toString("base64")}`;
    for (const f of [
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      `data:image/png;base64,${Buffer.from("x".repeat(400)).toString("base64")}`,
      soloMagico,
    ]) {
      const { r } = await conferma(id, { firmaCliente: f });
      assert.equal(r.status, 400, JSON.stringify(r.dati));
    }
  });

  test("la riga cambiata nel database dopo la firma: «non corrisponde» e PDF 409", async () => {
    const { id } = await creaRapportino();
    assert.equal((await conferma(id)).r.status, 200);
    await prisma.rapportino.update({
      where: { id },
      data: { descrizione: "Testo cambiato dopo la firma." },
    });
    const g = await tecnico.get<{ statoSigillo: string }>(
      `/api/rapportini/${id}`,
    );
    assert.equal(g.dati.statoSigillo, "non_corrisponde");
    const pdf = await tecnico.richiesta("GET", `/api/rapportini/${id}/pdf`);
    assert.equal(pdf.status, 409);
  });

  test("l'immagine della firma sostituita nel database: «non corrisponde» e PDF 409 (anche quella del tecnico)", async () => {
    for (const campo of ["firmaCliente", "firmaTecnico"] as const) {
      const { id } = await creaRapportino();
      assert.equal((await conferma(id)).r.status, 200);
      await prisma.rapportino.update({
        where: { id },
        data: { [campo]: nuovaFirma() },
      });
      const g = await tecnico.get<{ statoSigillo: string }>(
        `/api/rapportini/${id}`,
      );
      assert.equal(g.dati.statoSigillo, "non_corrisponde", campo);
      assert.equal(
        (await tecnico.richiesta("GET", `/api/rapportini/${id}/pdf`)).status,
        409,
        campo,
      );
    }
  });

  test("il PDF prende il ruolo dall'istantanea, non dalla colonna cambiata dopo", async () => {
    const { id } = await creaRapportino();
    assert.equal((await conferma(id)).r.status, 200);
    await prisma.rapportino.update({
      where: { id },
      data: { firmatarioRuolo: "Ruolo cambiato" },
    });
    const t = await testoPdf(id);
    assert.match(t, /Amministratore · firmato il/);
    assert.doesNotMatch(t, /Ruolo cambiato/);
  });

  test("un identificativo non valido → 400, non 500", async () => {
    const r = await tecnico.post(`/api/rapportini/non-un-uuid/conferma`, {});
    assert.equal(r.status, 400);
  });

  test("il tecnico rinominato non cambia il rapporto firmato: l'istantanea resta, il sigillo è intatto", async () => {
    const d = await master.post<{ id: string }>("/api/dipendenti", {
      nome: "Paolo",
      cognome: unico("Tecnico"),
    });
    assert.equal(d.status, 201, JSON.stringify(d.dati));
    const { id } = await creaRapportino(tecnico, ordineId, {
      tecnicoId: d.dati.id,
    });
    assert.equal((await conferma(id)).r.status, 200);
    await prisma.dipendente.update({
      where: { id: d.dati.id },
      data: { nome: "Anonimizzato", cognome: "Anonimizzato" },
    });
    const a = await anteprima(id, "Amministratore");
    assert.match(String(a.istantanea.tecnico), /^Paolo /);
    assert.equal(a.statoSigillo, "valido");
    // Листът рисува снимката: името отпреди, двата подписа, печатът с отпечатъка.
    const t = await testoPdf(id);
    assert.match(t, /Paolo /);
    assert.doesNotMatch(t, /Anonimizzato/);
    assert.match(t, /Il tecnico: Luca Bianchi/);
    assert.match(t, /Per il cliente: Anna Neri/);
    assert.match(
      t,
      /Porte di piano e serrature · Sostituito · Serratura piano 3/,
    );
    // Отпечатъкът е дълъг и може да мине на следващия ред.
    assert.match(t, /Firmato e confermato il .* · impronta\s+[0-9a-f]{64}/);
  });

  test("un ordine con rapporti non si elimina (409)", async () => {
    const o = await master.post<{ id: string }>("/api/ordini", {
      oggetto: unico("OrdDel"),
    });
    await creaRapportino(tecnico, o.dati.id);
    const del = await master.richiesta("DELETE", `/api/ordini/${o.dati.id}`);
    assert.equal(del.status, 409);
  });
});

describe("isolamento", () => {
  test("un'altra azienda non vede né conferma il rapporto; la firma già usata altrove è rifiutata senza dire dove", async () => {
    const slug = unico("conf")
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-");
    const t = await master.post<{ id: string }>("/api/tenants", {
      slug,
      ragioneSociale: "Azienda Conferma",
      email: `${slug}@test.local`,
    });
    assert.equal(t.status, 201);
    const utente = async (ruolo: string) => {
      const email = `${slug}-${ruolo.toLowerCase()}@test.local`;
      const u = await master.post("/api/utenti", {
        email,
        password: PASSWORD,
        nome: "Utente",
        cognome: ruolo,
        ruolo,
        tenantId: t.dati.id,
      });
      assert.equal(u.status, 201, JSON.stringify(u.dati));
      const sess = new Sessione();
      assert.equal(await sess.entra(email), 200);
      return sess;
    };
    const adminAltro = await utente("ADMIN");
    const altro = await utente("TECNICO");

    const { id } = await creaRapportino();
    assert.equal(
      (await altro.get(`/api/rapportini/${id}/conferma`)).status,
      404,
    );

    // Подпис, положен в първата фирма, е отказан и във втората.
    const usata = nuovaFirma();
    assert.equal(
      (await conferma((await creaRapportino()).id, { firmaCliente: usata })).r
        .status,
      200,
    );
    const ordAltro = await adminAltro.post<{ id: string }>("/api/ordini", {
      oggetto: unico("OrdAltro"),
    });
    assert.equal(ordAltro.status, 201, JSON.stringify(ordAltro.dati));
    const ord = ordAltro.dati.id;
    const rapAltro = await creaRapportino(altro, ord);
    const r = await conferma(rapAltro.id, { firmaCliente: usata, s: altro });
    assert.equal(r.r.status, 422, JSON.stringify(r.r.dati));
    assert.equal(r.r.dati.error, "Firma già usata: far firmare di nuovo");
  });
});
