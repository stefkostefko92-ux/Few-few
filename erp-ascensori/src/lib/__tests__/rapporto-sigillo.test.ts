// Отпечатъкът и печатът на рапорта (docs/spec/rapporto-intervento.md, т. 3, 6, 9). Канонът е договор: смяна на
// полетата или на реда им сменя всички отпечатъци — затова еталонът е закован тук, а нов канон = нов етикет.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ETICHETTA,
  ETICHETTA_STORICO,
  improntaContenuto,
  minutoRoma,
  oreCanoniche,
  type ContenutoRapporto,
} from "@/lib/rapporto/impronta";
import {
  kidDi,
  sigilloDi,
  verificaSigillo,
  type DatiSigillo,
} from "@/lib/rapporto/sigillo";

const CONTENUTO: ContenutoRapporto = {
  tenantId: "6f1d7c1e-2a4b-4c3d-9e8f-0a1b2c3d4e5f",
  chiave: "0b9c7a52-1d2e-4f3a-8b4c-5d6e7f8091a2",
  dataOra: "2026-12-02T09:10",
  oraArrivo: "09:10",
  oraFine: "11:45",
  ordineLavoroId: "7c2d9e10-3f4a-4b5c-8d6e-9f0a1b2c3d4e",
  tipoIntervento: "RIPARAZIONE",
  segnalato: "Cabina ferma al piano 3",
  statoArrivo: "FERMO",
  lavori: [
    {
      parte: "portePiano",
      azione: "sostituzione",
      descrizione: "Serratura al piano 3",
      quantita: "1",
    },
  ],
  controlli: { vFuni: true, vParacadute: null },
  proveFunzionamento: true,
  statoPartenza: "IN_SERVIZIO",
  esito: "RISOLTO",
  oreLavoro: "2.50",
  altriTecnici: "Marco Verdi",
  descrizione: "Sostituita la serratura del piano 3.",
  noteCliente: "Consigliata la sostituzione delle altre serrature.",
  materiali: "",
  istantanea: {
    impianto: {
      matricola: "MI 2019/0042",
      indirizzo: "Via Monte Santo 8, Milano",
    },
    tecnico: "Luca Bianchi",
    ordine: { numero: "ODL-2026-0012", oggetto: "Guasto porte" },
    materiali: [{ codice: "SER-3", nome: "Serratura", quantita: "1" }],
    ruoloFirmatario: "Amministratore",
  },
};

const CHIAVE = "k".repeat(40);
const ALTRA = "z".repeat(40);

describe("l'impronta del contenuto", () => {
  test("la stessa per lo stesso contenuto; il valore di riferimento è fisso", async () => {
    const a = await improntaContenuto(CONTENUTO);
    assert.equal(a, await improntaContenuto(structuredClone(CONTENUTO)));
    assert.match(a, /^[0-9a-f]{64}$/);
    // Еталон на канона `erp/rapporto/v1` — сверен и с независима сметка (Python, същият низ).
    // Сменя се САМО с нов етикет.
    assert.equal(
      a,
      "b3adcbdb6b01dadb8ea2cbc7366c28b9c89f313e65d5fed55ba0c6a140d81f32",
    );
    assert.equal(ETICHETTA, "erp/rapporto/v1");
  });

  test("ogni campo cambia l'impronta", async () => {
    const base = await improntaContenuto(CONTENUTO);
    const varianti: Partial<ContenutoRapporto>[] = [
      { tenantId: null },
      { chiave: "altro" },
      { dataOra: "2026-12-02T09:11" },
      { oraArrivo: "09:11" },
      { oraFine: null },
      { ordineLavoroId: "altro" },
      { tipoIntervento: "EMERGENZA" },
      { segnalato: "Altro" },
      { statoArrivo: "CON_ANOMALIE" },
      { lavori: [] },
      { controlli: { vFuni: false, vParacadute: null } },
      { controlli: { vFuni: true } },
      { proveFunzionamento: null },
      { statoPartenza: "DA_RICONTROLLARE" },
      { esito: "DA_COMPLETARE" },
      { oreLavoro: "2.75" },
      { altriTecnici: "" },
      { descrizione: "Altro." },
      { noteCliente: "" },
      { materiali: "Fascette" },
      { istantanea: { ...CONTENUTO.istantanea, tecnico: "ANONIMO" } },
      {
        istantanea: {
          ...CONTENUTO.istantanea,
          materiali: [
            { codice: "SER-3", nome: "Quadro completo", quantita: "1" },
          ],
        },
      },
      { istantanea: { ...CONTENUTO.istantanea, impianto: null } },
      { istantanea: { ...CONTENUTO.istantanea, ruoloFirmatario: null } },
    ];
    for (const v of varianti)
      assert.notEqual(
        await improntaContenuto({ ...CONTENUTO, ...v }),
        base,
        JSON.stringify(v),
      );
  });

  test("l'etichetta dei firmati prima del sigillo dà un'altra impronta", async () => {
    assert.notEqual(
      await improntaContenuto(CONTENUTO, ETICHETTA_STORICO),
      await improntaContenuto(CONTENUTO),
    );
  });
});

describe("i valori normalizzati, uguali sul telefono e sul server", () => {
  test("le ore: virgola o punto, sempre due decimali", () => {
    assert.equal(oreCanoniche("1,5"), "1.50");
    assert.equal(oreCanoniche("1.5"), "1.50");
    assert.equal(oreCanoniche(" 2 "), "2.00");
    assert.equal(oreCanoniche("0.25"), "0.25");
    assert.equal(oreCanoniche(""), "0.00");
  });

  test("il giorno e l'ora: al minuto, sull'orologio di Roma, qualunque sia il fuso del telefono", () => {
    assert.equal(
      minutoRoma(new Date("2026-12-02T09:10:00Z")),
      "2026-12-02T10:10",
    );
    assert.equal(
      minutoRoma(new Date("2026-07-02T09:10:59.999Z")),
      "2026-07-02T11:10",
    );
    assert.equal(
      minutoRoma(new Date("2026-12-31T23:30:00Z")),
      "2027-01-01T00:30",
    );
  });
});

describe("il sigillo", () => {
  const dati = (impronta: string): DatiSigillo => ({
    impronta,
    hashTecnico: "a".repeat(64),
    hashCliente: "b".repeat(64),
    nomeTecnico: "Luca Bianchi",
    nomeCliente: "Anna Neri",
    numero: "RAP-2026-0042",
    confermatoAt: "2026-12-02T10:50:00.000Z",
    firmatoAt: "2026-12-02T10:50:00.000Z",
    confermatoDa: "4e5f6a7b-8c9d-4e0f-a1b2-c3d4e5f6a7b8",
  });

  test("valido con la stessa chiave; ogni campo cambiato lo rompe", async () => {
    const impronta = await improntaContenuto(CONTENUTO);
    const d = dati(impronta);
    const sigillo = sigilloDi(CHIAVE, d);
    assert.match(sigillo, /^[0-9a-f]{64}$/);
    const riga = { ...d, sigillo, sigilloKid: kidDi(CHIAVE) };
    assert.equal(verificaSigillo(riga, { attuale: CHIAVE }), "valido");
    for (const campo of Object.keys(d) as (keyof DatiSigillo)[])
      assert.equal(
        verificaSigillo(
          { ...riga, [campo]: `${d[campo]}x` },
          { attuale: CHIAVE },
        ),
        "non_corrisponde",
        campo,
      );
    assert.equal(
      verificaSigillo(
        { ...riga, sigillo: "0".repeat(64) },
        { attuale: CHIAVE },
      ),
      "non_corrisponde",
    );
  });

  test("la chiave precedente serve solo a verificare; chiave sconosciuta o assente: verifica impossibile", async () => {
    const d = dati(await improntaContenuto(CONTENUTO));
    const riga = {
      ...d,
      sigillo: sigilloDi(ALTRA, d),
      sigilloKid: kidDi(ALTRA),
    };
    assert.equal(
      verificaSigillo(riga, { attuale: CHIAVE, precedente: ALTRA }),
      "valido",
    );
    assert.equal(verificaSigillo(riga, { attuale: CHIAVE }), "impossibile");
    assert.equal(verificaSigillo(riga, {}), "impossibile");
  });

  test("il kid: 16 caratteri, diverso per chiave; una chiave corta non firma", () => {
    assert.match(kidDi(CHIAVE), /^[0-9a-f]{16}$/);
    assert.notEqual(kidDi(CHIAVE), kidDi(ALTRA));
    assert.throws(() => sigilloDi("corta", dati("x")), /CHIAVE_SIGILLO/);
  });
});
