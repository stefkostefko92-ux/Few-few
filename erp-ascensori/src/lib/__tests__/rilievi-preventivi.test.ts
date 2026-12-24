// Офертата от Rilievi → гестионала (docs/spec/rilievi.md, етап 2, критерий 1):
// преводът на редовете е ТОЧЕН до цент, сборовете се сверяват, двата
// отпечатъка хващат промяна в съдържанието, а не в статуса.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ESITO_DA_RILIEVI,
  MAX_TESTO,
  STATI_IMPORTABILI,
  dataDecisione,
  elencoPreventiviRilieviSchema,
  giorniValidita,
  importabile,
  imponibileRigaRilievi,
  improntaErp,
  improntaRilievi,
  notaImportazione,
  preventivoRilieviSchema,
  problemaImportazione,
  taglia,
  totaliCoincidono,
  vociDaRilievi,
  type PreventivoRilievi,
  type RigaRilievi,
} from "../rilievi-preventivi";

const FUNE: RigaRilievi = {
  codice: "FUN-10",
  descrizione: "Fune 10 mm",
  unita: "m",
  quantita: 2505,
  prezzo: 1200,
  sconto: 1000,
  iva: 22,
};
const ORE: RigaRilievi = {
  codice: null,
  descrizione: "Manodopera",
  unita: "h",
  quantita: 3000,
  prezzo: 4500,
  sconto: 0,
  iva: 22,
};

const DET: PreventivoRilievi = {
  id: "cprv000000000000000000001",
  numero: 12,
  data: "2026-12-01",
  validitaGiorni: 30,
  stato: "ACCETTATO",
  statoIl: "2026-12-02T09:30:00.000Z",
  aggiornatoIl: "2026-12-02T09:30:00.000Z",
  cliente: {
    nome: "Condominio Aurora",
    indirizzo: "Via Verdi 3, Milano",
    piva: "01234567890",
    email: "amministrazione@aurora.it",
  },
  oggetto: "Sostituzione funi",
  impianto: "Via Verdi 3",
  scheda: { id: "cschedaaaaaaaaaaaaaaaaaa1", matricola: "MI 123" },
  righe: [FUNE, ORE],
  note: "Lavori in due giorni",
  condizioni: "Pagamento a 30 giorni",
  imponibile: 16205,
  imposta: 3565,
  totale: 19770,
};

describe("редовете", () => {
  test("количество с до 2 десетични и без отстъпка — същият ред", () => {
    assert.deepEqual(vociDaRilievi([ORE]), [
      {
        descrizione: "Manodopera (h)",
        quantita: "3.00",
        prezzoUnitario: "45.00",
        aliquotaIva: "22.00",
      },
    ]);
  });
  test("с отстъпка или 3 десетични — 1 × облагаемото, сметнато като в Rilievi", () => {
    // 2,505 × 12,00 = 30,06 → −10 % (3,006 → 3,01) = 27,05
    assert.equal(imponibileRigaRilievi(FUNE), 2705);
    assert.deepEqual(vociDaRilievi([FUNE]), [
      {
        descrizione: "[FUN-10] Fune 10 mm — 2,505 m × 12,00 € − sconto 10 %",
        quantita: "1.00",
        prezzoUnitario: "27.05",
        aliquotaIva: "22.00",
      },
    ]);
    // Половината — нагоре: 1,005 × 0,01 € = 0,01005 € → 1 цент.
    assert.equal(
      imponibileRigaRilievi({ quantita: 1005, prezzo: 1, sconto: 0 }),
      1,
    );
    assert.deepEqual(
      vociDaRilievi([
        {
          codice: null,
          descrizione: "Staffa",
          unita: null,
          quantita: 1000,
          prezzo: 999,
          sconto: 1250,
          iva: 10,
        },
      ]),
      [
        {
          descrizione: "Staffa — 1 × 9,99 € − sconto 12,5 %",
          quantita: "1.00",
          prezzoUnitario: "8.74",
          aliquotaIva: "10.00",
        },
      ],
    );
  });
  test("дълго описание: съкращава се текстът, кодът и числата остават; до 300 знака", () => {
    const [v] = vociDaRilievi([{ ...FUNE, descrizione: "x".repeat(300) }]);
    assert.equal(v.descrizione.length, 300);
    assert.ok(v.descrizione.startsWith("[FUN-10] xxx"));
    assert.ok(v.descrizione.endsWith("… — 2,505 m × 12,00 € − sconto 10 %"));
  });
  test("сборовете на превода = сборовете на Rilievi (ДДС по ставка); цент разлика — не", () => {
    const voci = vociDaRilievi(DET.righe);
    assert.equal(totaliCoincidono(voci, DET), true);
    assert.equal(totaliCoincidono(voci, { ...DET, totale: 19771 }), false);
    assert.equal(totaliCoincidono(voci, { ...DET, imposta: 3564 }), false);
    // 22 % на 0,32 → 0,07 по обобщение (0,06 по редове).
    const tre: RigaRilievi[] = [10, 10, 12].map((prezzo, i) => ({
      codice: null,
      descrizione: `R${i}`,
      unita: null,
      quantita: 1000,
      prezzo,
      sconto: 0,
      iva: 22,
    }));
    assert.equal(
      totaliCoincidono(vociDaRilievi(tre), {
        imponibile: 32,
        imposta: 7,
        totale: 39,
      }),
      true,
    );
  });
});

describe("офертата", () => {
  test("внасят се само изпратените и приетите; кое потвърждение на кой статус", () => {
    assert.deepEqual(STATI_IMPORTABILI, ["INVIATO", "ACCETTATO"]);
    assert.equal(importabile("INVIATO"), true);
    assert.equal(importabile("ACCETTATO"), true);
    assert.equal(importabile("RIFIUTATO"), false);
    assert.equal(importabile("BOZZA"), false);
    assert.deepEqual(ESITO_DA_RILIEVI, {
      APPROVATO: "ACCETTATO",
      RIFIUTATO: "RIFIUTATO",
    });
  });
  test("защо не влиза: статус, ред над тавана на гестионала, сборове", () => {
    assert.equal(problemaImportazione(DET), null);
    assert.match(
      problemaImportazione({ ...DET, stato: "RIFIUTATO" }) ?? "",
      /inviati o accettati/,
    );
    assert.match(
      problemaImportazione({
        ...DET,
        righe: [{ ...ORE, prezzo: 100_000_000 }],
        imponibile: 300_000_000,
        imposta: 66_000_000,
        totale: 366_000_000,
      }) ?? "",
      /limiti del gestionale/,
    );
    assert.match(
      problemaImportazione({ ...DET, totale: 1 }) ?? "",
      /totali non coincidono/,
    );
  });
  test("отпечатъкът в Rilievi: съдържанието го сменя; статусът, датите и картата — не", () => {
    const a = improntaRilievi(DET);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(
      improntaRilievi({
        ...DET,
        stato: "INVIATO",
        statoIl: null,
        aggiornatoIl: "2026-12-03T00:00:00.000Z",
        scheda: null,
      }),
      a,
    );
    for (const altro of [
      { righe: [{ ...FUNE, prezzo: 1201 }, ORE] },
      { cliente: { ...DET.cliente, piva: "1" } },
      { condizioni: "Pagamento a 60 giorni" },
      { validitaGiorni: 60 },
      { note: null },
    ])
      assert.notEqual(improntaRilievi({ ...DET, ...altro }), a);
  });
  test("отпечатъкът в гестионала: заглавието и редовете по реда им", () => {
    const voci = vociDaRilievi(DET.righe).map((v, ordine) => ({
      ...v,
      ordine,
    }));
    const base = {
      oggetto: "Sostituzione funi",
      descrizione: "Lavori in due giorni",
      note: "Da Rilievi…",
      validitaGiorni: 29,
      voci,
    };
    const a = improntaErp(base);
    assert.match(a, /^[0-9a-f]{64}$/);
    // Decimal от базата („27.05“ като обект) и редът на четене не сменят нищо.
    assert.equal(
      improntaErp({
        ...base,
        voci: [...voci]
          .reverse()
          .map((v) => ({
            ...v,
            prezzoUnitario: { toString: () => v.prezzoUnitario },
          })),
      }),
      a,
    );
    for (const altro of [
      { oggetto: "Altro" },
      { descrizione: null },
      { note: "Cambiata" },
      { validitaGiorni: 30 },
      { voci: voci.slice(1) },
      { voci: voci.map((v, i) => (i ? v : { ...v, prezzoUnitario: "27.06" })) },
    ])
      assert.notEqual(improntaErp({ ...base, ...altro }), a);
  });
  test("бележката: номер и ден, клиентът без имейла, условията; приетата казва кога", () => {
    const n = notaImportazione(DET);
    for (const parte of [
      "Da Rilievi Impianti: preventivo n. 12 del 01/12/2026",
      "Cliente: Condominio Aurora · Via Verdi 3, Milano · P. IVA/CF 01234567890",
      "Accettato in Rilievi il 02/12/2026",
      "Condizioni: Pagamento a 30 giorni",
    ])
      assert.ok(n.includes(parte), parte);
    assert.ok(!n.includes("@"), "без имейла");
    const inviato = notaImportazione({
      ...DET,
      stato: "INVIATO",
      cliente: { nome: "Rossi", indirizzo: null, piva: null, email: null },
      condizioni: null,
    });
    assert.equal(
      inviato,
      "Da Rilievi Impianti: preventivo n. 12 del 01/12/2026\nCliente: Rossi",
    );
    assert.ok(
      notaImportazione({ ...DET, condizioni: "c".repeat(2000) }).length <=
        MAX_TESTO,
    );
  });
  test("дълъг текст: съкратен с бележка, не тихо", () => {
    assert.equal(MAX_TESTO, 2000);
    assert.equal(taglia("breve"), "breve");
    const t = taglia("a".repeat(2500));
    assert.equal(t.length, 2000);
    assert.ok(t.endsWith("… (testo completo in Rilievi)"));
  });
  test("валидността свършва в същия ден като в Rilievi (по Рим), между 1 и 365", () => {
    // 01/12 + 30 = 31/12; днес 02/12 по Рим → 29 дни.
    assert.equal(giorniValidita(DET, new Date("2026-12-02T10:00:00Z")), 29);
    // 23:30 UTC на 1-ви е вече 2-ри в Рим.
    assert.equal(giorniValidita(DET, new Date("2026-12-01T23:30:00Z")), 29);
    assert.equal(giorniValidita(DET, new Date("2027-03-01T10:00:00Z")), 1);
    assert.equal(
      giorniValidita(
        { ...DET, validitaGiorni: 365, data: "2026-12-01" },
        new Date("2026-11-20T10:00:00Z"),
      ),
      365,
    );
  });
  test("денят на решението от Rilievi — между деня на офертата и сега, иначе null", () => {
    const ora = new Date("2026-12-02T12:00:00Z");
    assert.deepEqual(dataDecisione(DET, ora), new Date(DET.statoIl!));
    assert.equal(dataDecisione({ ...DET, statoIl: null }, ora), null);
    assert.equal(
      dataDecisione({ ...DET, statoIl: "2026-12-03T00:00:00.000Z" }, ora),
      null,
    );
    assert.equal(
      dataDecisione({ ...DET, statoIl: "2026-11-30T09:00:00.000Z" }, ora),
      null,
    );
  });
  test("схемите отказват чужда форма, дробни, отрицателни и над тавана", () => {
    assert.equal(preventivoRilieviSchema.safeParse(DET).success, true);
    for (const riga of [
      { ...FUNE, prezzo: 12.5 },
      { ...FUNE, quantita: -1 },
      { ...FUNE, quantita: 0 },
      { ...FUNE, iva: 21 },
      { ...FUNE, sconto: 10_001 },
      { ...FUNE, extra: 1 },
    ])
      assert.equal(
        preventivoRilieviSchema.safeParse({ ...DET, righe: [riga] }).success,
        false,
        JSON.stringify(riga),
      );
    assert.equal(
      preventivoRilieviSchema.safeParse({ ...DET, totale: "197,70" }).success,
      false,
    );
    assert.equal(
      preventivoRilieviSchema.safeParse({ ...DET, righe: Array(101).fill(ORE) })
        .success,
      false,
    );
    assert.equal(
      elencoPreventiviRilieviSchema.safeParse({
        totale: 1,
        pagina: 1,
        pagine: 1,
        preventivi: [
          {
            id: DET.id,
            numero: 12,
            data: "2026-12-01",
            cliente: "Condominio Aurora",
            oggetto: "Sostituzione funi",
            totale: 19770,
            stato: "ACCETTATO",
            statoIl: null,
            scheda: null,
            aggiornatoIl: DET.aggiornatoIl,
          },
        ],
      }).success,
      true,
    );
    assert.equal(
      elencoPreventiviRilieviSchema.safeParse({ qualcosa: 1 }).success,
      false,
    );
  });
});
