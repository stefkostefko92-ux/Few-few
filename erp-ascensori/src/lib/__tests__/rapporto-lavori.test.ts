// Редовете „Lavori eseguiti“ на рапорта (docs/spec/rapporto-intervento.md): частта на уредбата, действието,
// описанието и количеството — като в Rilievi. Входът е строг (грешка с обяснение), записаното се чете с недоверие.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  AZIONI,
  ETICHETTA_AZIONE,
  ETICHETTA_PARTE,
  ETICHETTA_STATO_ARRIVO,
  ETICHETTA_STATO_PARTENZA,
  MAX_LAVORI,
  PARTI,
  STATI_ARRIVO,
  STATI_PARTENZA,
  lavoriSalvati,
  schemaLavori,
} from "@/lib/rapporto/lavori";

describe("le voci", () => {
  test("le parti, le azioni e gli stati di Rilievi, ognuno con la sua etichetta italiana", () => {
    assert.equal(PARTI.length, 16);
    assert.equal(AZIONI.length, 7);
    assert.deepEqual(
      [...STATI_ARRIVO],
      ["IN_SERVIZIO", "CON_ANOMALIE", "FERMO"],
    );
    assert.deepEqual(
      [...STATI_PARTENZA],
      [
        "IN_SERVIZIO",
        "DA_RICONTROLLARE",
        "IN_ATTESA_RICAMBI",
        "FERMO_PER_SICUREZZA",
      ],
    );
    for (const p of PARTI) assert.ok(ETICHETTA_PARTE[p], p);
    for (const a of AZIONI) assert.ok(ETICHETTA_AZIONE[a], a);
    for (const s of STATI_ARRIVO) assert.ok(ETICHETTA_STATO_ARRIVO[s], s);
    for (const s of STATI_PARTENZA) assert.ok(ETICHETTA_STATO_PARTENZA[s], s);
    assert.equal(ETICHETTA_PARTE.portePiano, "Porte di piano e serrature");
    assert.equal(ETICHETTA_AZIONE.sostituzione, "Sostituito");
    assert.equal(
      ETICHETTA_STATO_PARTENZA.FERMO_PER_SICUREZZA,
      "Fermo per motivi di sicurezza",
    );
  });
});

describe("l'ingresso", () => {
  const riga = {
    parte: "portePiano",
    azione: "sostituzione",
    descrizione: "  Serratura\tal\npiano 3  ",
    quantita: " 1 ",
  };

  test("una riga valida: spazi e a capo raccolti in una riga sola", () => {
    const r = schemaLavori.safeParse([riga]);
    assert.ok(r.success);
    assert.deepEqual(r.data, [
      {
        parte: "portePiano",
        azione: "sostituzione",
        descrizione: "Serratura al piano 3",
        quantita: "1",
      },
    ]);
  });

  test("descrizione e quantità facoltative; vuoto è una lista vuota", () => {
    const r = schemaLavori.safeParse([
      { parte: "quadro", azione: "controllo" },
    ]);
    assert.ok(r.success);
    assert.deepEqual(r.data, [
      { parte: "quadro", azione: "controllo", descrizione: "", quantita: "" },
    ]);
    assert.deepEqual(schemaLavori.parse([]), []);
  });

  test("parte o azione sconosciute, testi troppo lunghi, troppe righe: errore, niente di salvato", () => {
    for (const sbagliato of [
      [{ ...riga, parte: "tetto" }],
      [{ ...riga, azione: "demolito" }],
      [{ ...riga, descrizione: "x".repeat(161) }],
      [{ ...riga, quantita: "1".repeat(21) }],
      Array.from({ length: MAX_LAVORI + 1 }, () => riga),
      "non una lista",
      [null],
    ])
      assert.equal(
        schemaLavori.safeParse(sbagliato).success,
        false,
        JSON.stringify(sbagliato).slice(0, 60),
      );
  });
});

describe("il salvato, letto con diffidenza", () => {
  test("solo le righe valide, nell'ordine, al massimo MAX_LAVORI; il resto cade", () => {
    const buona = {
      parte: "funi",
      azione: "controllo",
      descrizione: "Funi",
      quantita: "",
    };
    const letto = lavoriSalvati([
      buona,
      { parte: "tetto", azione: "controllo", descrizione: "", quantita: "" },
      "spazzatura",
      { ...buona, descrizione: "x".repeat(500) },
      ...Array.from({ length: 30 }, (_, i) => ({
        ...buona,
        descrizione: `Riga ${i}`,
      })),
    ]);
    assert.equal(letto.length, MAX_LAVORI);
    assert.deepEqual(letto[0], buona);
    assert.equal(letto[1].descrizione, "Riga 0");
    assert.deepEqual(lavoriSalvati(null), []);
    assert.deepEqual(lavoriSalvati({ 0: buona }), []);
  });
});
