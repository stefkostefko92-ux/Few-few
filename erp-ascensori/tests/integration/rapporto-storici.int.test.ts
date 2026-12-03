// Подписаните преди печата (docs/spec/rapporto-intervento.md, т. 9 — F1): запечатват се ВЕДНЪЖ при деплоя, с етикета
// `erp/rapporto/legacy/v1`. Доказва „непроменено от деплоя“, не „от подписа“; незапечатаният е „non corrisponde“.

import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { comeRuolo, Sessione, unico } from "./_client";
import { prisma } from "../../src/lib/prisma";
import { sigillaStorici } from "../../src/lib/rapporto/storici-db";

let master: Sessione;
let tecnico: Sessione;
let ordineId: string;

after(() => prisma.$disconnect());

before(async () => {
  master = await comeRuolo("MASTER");
  tecnico = await comeRuolo("TECNICO");
  const o = await master.post<{ id: string }>("/api/ordini", {
    oggetto: unico("OrdStorico"),
  });
  assert.equal(o.status, 201);
  ordineId = o.dati.id;
});

/** Рапорт, подписан по стария начин (само клиентът, без печат) — както го оставя миграцията. */
async function firmatoPrima(): Promise<string> {
  const r = await tecnico.post<{ id: string }>(
    `/api/ordini/${ordineId}/rapportini`,
    { descrizione: "Intervento firmato prima del sigillo.", oreLavoro: "2" },
  );
  assert.equal(r.status, 201);
  await prisma.rapportino.update({
    where: { id: r.dati.id },
    data: {
      firmaCliente: `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(300).fill(0x42)]).toString("base64")}`,
      firmatarioNome: "Mario Rossi",
      firmatarioRuolo: "Portiere",
      firmatoAt: new Date("2026-11-20T10:00:00Z"),
      storicoDaSigillare: true,
    },
  });
  return r.dati.id;
}

const stato = async (id: string) =>
  (
    await tecnico.get<{
      statoSigillo: string;
      etichettaSigillo: string | null;
    }>(`/api/rapportini/${id}`)
  ).dati;

describe("i rapporti firmati prima del sigillo", () => {
  test("prima del sigillo: «non corrisponde» e niente PDF; dopo: valido, una volta sola", async () => {
    const id = await firmatoPrima();
    assert.equal((await stato(id)).statoSigillo, "non_corrisponde");
    assert.equal(
      (await tecnico.richiesta("GET", `/api/rapportini/${id}/pdf`)).status,
      409,
    );

    const prima = await sigillaStorici();
    assert.ok(prima.sigillati >= 1, JSON.stringify(prima));
    const s = await stato(id);
    assert.equal(s.statoSigillo, "valido");
    assert.equal(s.etichettaSigillo, "erp/rapporto/legacy/v1");
    assert.equal(
      (await tecnico.richiesta("GET", `/api/rapportini/${id}/pdf`)).status,
      200,
    );
    const riga = await prisma.rapportino.findUniqueOrThrow({ where: { id } });
    assert.equal(riga.storicoDaSigillare, false);
    // Il vecchio PNG non è del canvas: sotto il sigillo va l'hash della stringa stessa.
    assert.match(String(riga.firmaClienteHash), /^[0-9a-f]{64}$/);
    // Nel PDF la data vera della firma, non quella del sigillo.
    const pdf = await fetch(
      `${process.env.TEST_BASE_URL ?? "http://127.0.0.1:3021"}/api/rapportini/${id}/pdf`,
      { headers: { Cookie: tecnico.cookieHeader() } },
    );
    assert.equal(pdf.status, 200);
    const dir = mkdtempSync(join(tmpdir(), "sto-"));
    writeFileSync(join(dir, "r.pdf"), Buffer.from(await pdf.arrayBuffer()));
    const t = execFileSync("pdftotext", ["-raw", join(dir, "r.pdf"), "-"], {
      encoding: "utf8",
    });
    assert.match(t, /Portiere · firmato il 20\/11\/2026/);
    assert.match(t, /Firmato prima del sigillo/);
    const sigillo = riga.sigillo;

    // Идемпотентно: втори пуск не пипа запечатания.
    await sigillaStorici();
    assert.equal(
      (await prisma.rapportino.findUniqueOrThrow({ where: { id } })).sigillo,
      sigillo,
    );

    // Сменен след запечатването → „non corrisponde“: съдържанието, часът на подписа, образът.
    for (const data of [
      { descrizione: "Cambiato dopo il sigillo." },
      { firmatoAt: new Date("2026-11-21T10:00:00Z") },
      {
        firmaCliente: `data:image/png;base64,${Buffer.from("altro".repeat(80)).toString("base64")}`,
      },
    ]) {
      const prima = await prisma.rapportino.findUniqueOrThrow({
        where: { id },
      });
      await prisma.rapportino.update({ where: { id }, data });
      assert.equal(
        (await stato(id)).statoSigillo,
        "non_corrisponde",
        JSON.stringify(Object.keys(data)),
      );
      await prisma.rapportino.update({
        where: { id },
        data: {
          descrizione: prima.descrizione,
          firmatoAt: prima.firmatoAt,
          firmaCliente: prima.firmaCliente,
        },
      });
      assert.equal((await stato(id)).statoSigillo, "valido");
    }
  });

  test("senza chiave non sigilla nulla e lo dice", async () => {
    const id = await firmatoPrima();
    const esito = await sigillaStorici({});
    assert.equal(esito.motivo, "chiave_assente");
    assert.equal(esito.sigillati, 0);
    assert.equal(
      (await prisma.rapportino.findUniqueOrThrow({ where: { id } }))
        .storicoDaSigillare,
      true,
    );
    await sigillaStorici();
  });
});

describe("readyz", () => {
  test("con il token mostra che la firma dei rapportini è attiva; senza, solo «pronto»", async () => {
    const base = process.env.TEST_BASE_URL ?? "http://127.0.0.1:3021";
    const conToken = await fetch(`${base}/api/readyz`, {
      headers: { "x-health-token": process.env.HEALTH_TOKEN ?? "" },
    });
    const d = (await conToken.json()) as { firma?: boolean; pronto: boolean };
    assert.equal(d.firma, true, JSON.stringify(d));
    const senza = (await (await fetch(`${base}/api/readyz`)).json()) as Record<
      string,
      unknown
    >;
    assert.deepEqual(Object.keys(senza), ["pronto"]);
  });
});
