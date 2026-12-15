// Одобрение на офертата онлайн — docs/spec/approvazione-preventivo.md, т. 1–5.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  generaChiaveApprovazione,
  hashChiave,
  RE_CHIAVE,
  scadenzaLink,
  linkValido,
  improntaPreventivo,
  decisioneSchema,
} from "../approvazione";

const d = (s: string) => new Date(s);

describe("ключът (т. 1)", () => {
  test("128 бита base64url; пази се само отпечатъкът", () => {
    const a = generaChiaveApprovazione();
    const b = generaChiaveApprovazione();
    assert.match(a, RE_CHIAVE);
    assert.notEqual(a, b);
    assert.match(hashChiave(a), /^[0-9a-f]{64}$/);
    assert.equal(hashChiave(a), hashChiave(a));
    assert.notEqual(hashChiave(a), hashChiave(b));
    assert.equal(RE_CHIAVE.test("x".repeat(21)), false);
    assert.equal(RE_CHIAVE.test("a/b+cdefghijklmnopqrst"), false);
  });
});

describe("срокът и валидността (т. 2–3)", () => {
  test("денят на връзката + валидността на офертата", () => {
    assert.equal(
      scadenzaLink(d("2026-12-01T10:00:00Z"), 30).toISOString(),
      "2026-12-31T10:00:00.000Z",
    );
  });
  test("важи само при INVIATO и преди срока", () => {
    const ora = d("2026-12-10T10:00:00Z");
    const scade = d("2026-12-31T10:00:00Z");
    assert.equal(linkValido("INVIATO", scade, ora), true);
    assert.equal(linkValido("INVIATO", d("2026-12-10T09:59:59Z"), ora), false);
    assert.equal(linkValido("INVIATO", null, ora), false);
    for (const s of ["BOZZA", "APPROVATO", "RIFIUTATO", "SCADUTO"])
      assert.equal(linkValido(s, scade, ora), false, s);
  });
});

describe("отпечатъкът (т. 4)", () => {
  const base = {
    numero: "PRV-2026-0007",
    oggetto: "Ammodernamento impianto MI-2024-0158",
    totaleNetto: "1000.00",
    totaleIva: "220.00",
    totaleLordo: "1220.00",
    voci: [
      {
        descrizione: "Rischio n. 3 — Precisione di arresto",
        quantita: "1",
        prezzoUnitario: "1000",
        aliquotaIva: "22",
        totale: "1000.00",
      },
    ],
  };
  test("стабилен, в центове — „1000“ и „1000.00“ са едно", () => {
    const a = improntaPreventivo(base);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(
      improntaPreventivo({
        ...base,
        voci: [
          { ...base.voci[0], prezzoUnitario: "1000.00", quantita: "1.00" },
        ],
      }),
      a,
    );
  });
  test("всяка промяна в съдържанието го сменя", () => {
    const a = improntaPreventivo(base);
    assert.notEqual(
      improntaPreventivo({
        ...base,
        voci: [{ ...base.voci[0], prezzoUnitario: "1000.01" }],
      }),
      a,
    );
    assert.notEqual(
      improntaPreventivo({ ...base, oggetto: base.oggetto + " " }),
      a,
    );
    assert.notEqual(
      improntaPreventivo({
        ...base,
        voci: [...base.voci, { ...base.voci[0], descrizione: "Altro" }],
      }),
      a,
    );
  });
});

describe("решението (т. 5)", () => {
  test("приемане: име и декларация; отказ: име, причина по избор", () => {
    // Решението носи отпечатъка, който страницата е показала: ред, сменен
    // междувременно, не бива да бъде „приет“ невиждан.
    const impronta = "a".repeat(64);
    const ok = (v: unknown) =>
      decisioneSchema.safeParse({ impronta, ...(v as object) }).success;
    assert.equal(
      decisioneSchema.safeParse({
        decisione: "RIFIUTATO",
        nome: "Mario Rossi",
      }).success,
      false,
      "без отпечатък",
    );
    assert.equal(
      ok({ decisione: "RIFIUTATO", nome: "Mario Rossi", impronta: "zz" }),
      false,
    );
    assert.equal(
      ok({ decisione: "APPROVATO", nome: "Mario Rossi", autorizzato: true }),
      true,
    );
    assert.equal(
      ok({
        decisione: "APPROVATO",
        nome: "Mario Rossi",
        autorizzato: true,
        dataDelibera: "2026-11-20",
      }),
      true,
    );
    assert.equal(
      ok({ decisione: "APPROVATO", nome: "Mario Rossi", autorizzato: false }),
      false,
      "без декларация",
    );
    assert.equal(
      ok({ decisione: "APPROVATO", nome: "Mo", autorizzato: true }),
      false,
    );
    assert.equal(ok({ decisione: "RIFIUTATO", nome: "Mario Rossi" }), true);
    assert.equal(
      ok({ decisione: "RIFIUTATO", nome: "Mario Rossi", nota: "Costo" }),
      true,
    );
    assert.equal(ok({ decisione: "SCADUTO", nome: "Mario Rossi" }), false);
    assert.equal(
      ok({
        decisione: "RIFIUTATO",
        nome: "Mario Rossi",
        nota: "x".repeat(1001),
      }),
      false,
    );
  });
});

describe("писмото до офиса", () => {
  test("номер и решение — без името и без сумите", async () => {
    const { modelloPreventivoDeciso } = await import("../notifiche/modelli");
    const a = modelloPreventivoDeciso({
      preventivoId: "p1",
      numero: "PRV-2026-0007",
      decisione: "APPROVATO",
      appUrl: "https://erp.example",
    });
    assert.equal(a.tipo, "PREVENTIVO_DECISO");
    assert.equal(a.chiave, "preventivo-deciso:p1");
    assert.match(a.oggetto, /PRV-2026-0007 approvato online/);
    assert.match(a.corpo, /https:\/\/erp\.example\/preventivi\/p1/);
    const r = modelloPreventivoDeciso({
      preventivoId: "p1",
      numero: "PRV-2026-0007",
      decisione: "RIFIUTATO",
      appUrl: "https://erp.example",
    });
    assert.match(r.oggetto, /rifiutato online/);
    assert.doesNotMatch(a.corpo + r.corpo, /€|Mario/);
  });
});
