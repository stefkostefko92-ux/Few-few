// Ri.Ba. — docs/spec/riba.md, т. 1–6. Позициите са по CBI-RIB-001 v6.02,
// както ги описва публичният анекс на ING (v1.0, 09.2016).

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  testoCbi,
  campoAn,
  campoN,
  bancaDaIban,
  dataCbi,
  generaFileRiba,
  erroriEffetto,
  erroriCreditore,
  numeroRicevuta,
  LUNGHEZZA_RECORD,
  MASSIMO_EFFETTI_DISTINTA,
  propostaDistinta,
  type CreditoreRiba,
  type EffettoRibaInput,
} from "../riba";

/** Позиции 1-базирани и включителни, като в спецификацията. */
const pos = (riga: string, da: number, a: number) => riga.slice(da - 1, a);

const CREDITORE: CreditoreRiba = {
  codiceSia: "AB123",
  iban: "IT60X0542811101000000123456",
  ragioneSociale: "Ascensori Rossi S.r.l.",
  indirizzo: "Via Roma 1",
  cap: "20121",
  citta: "Milano",
  provincia: "MI",
  codiceFiscale: "01234567890",
};

const effetto = (n: number, importoCents: number): EffettoRibaInput => ({
  progressivo: n,
  numeroRicevuta: 202600000 + n,
  scadenza: new Date("2027-01-31T12:00:00Z"),
  importoCents,
  debitore: {
    denominazione: "Condominio Via Verdi 3",
    codiceFiscale: "97012345678",
    indirizzo: "Via Verdi 3",
    cap: "20122",
    citta: "Milano",
    provincia: "MI",
    abi: "03069",
    cab: "09400",
  },
  riferimento: "Fattura FT-2026-0123 del 01/12/2026 - canone manutenzione",
});

describe("текстът и полетата (т. 1)", () => {
  test("главни, без диакритика, само знаците на стандарта", () => {
    assert.equal(testoCbi("Società Perché"), "SOCIETA PERCHE");
    assert.equal(testoCbi("Via Dell'Orso, 5/a"), "VIA DELL'ORSO, 5/A");
    assert.equal(testoCbi("Ufficio € 50% & co."), "UFFICIO   50    CO.");
    assert.equal(testoCbi("Ąčęź"), "ACEZ");
  });
  test("буквено-цифрово — вляво с интервали; цифрово — вдясно с нули; режe", () => {
    assert.equal(campoAn("Ab", 5), "AB   ");
    assert.equal(campoAn("abcdefgh", 3), "ABC");
    assert.equal(campoN(42, 6), "000042");
    assert.equal(campoN("0347", 5), "00347");
    assert.throws(() => campoN(1234567, 6), /lungo/);
    assert.throws(() => campoN(-1, 3), /non valido/);
    assert.throws(() => campoN("12a", 5), /non valido/);
  });
  test("датата е ддммгг по календара на Рим", () => {
    assert.equal(dataCbi(new Date("2027-01-31T12:00:00Z")), "310127");
    // 31.12 23:30 UTC е вече 1 януари в Рим
    assert.equal(dataCbi(new Date("2026-12-31T23:30:00Z")), "010127");
  });
});

describe("IBAN (т. 5)", () => {
  test("италиански, mod-97 → ABI, CAB, сметка", () => {
    assert.deepEqual(bancaDaIban("IT60 X054 2811 1010 0000 0123 456"), {
      abi: "05428",
      cab: "11101",
      conto: "000000123456",
    });
  });
  test("грешна контролна сума, чужд или къс → null", () => {
    assert.equal(bancaDaIban("IT61X0542811101000000123456"), null);
    assert.equal(bancaDaIban("DE89370400440532013000"), null);
    assert.equal(bancaDaIban("IT60X05428"), null);
    assert.equal(bancaDaIban(""), null);
  });
});

describe("файлът (т. 2–4)", () => {
  const data = new Date("2026-12-01T10:00:00Z");
  const file = generaFileRiba({
    creditore: CREDITORE,
    nomeSupporto: "DR2026000001011226",
    dataCreazione: data,
    effetti: [effetto(1, 12301), effetto(2, 12302)],
  });
  const righe = file.split("\r\n");

  test("CRLF след всеки запис; 7 × N + 2 записа по 120 знака", () => {
    assert.ok(file.endsWith("\r\n"));
    assert.equal(righe.pop(), "");
    assert.equal(LUNGHEZZA_RECORD, 120);
    assert.equal(righe.length, 7 * 2 + 2);
    for (const r of righe) assert.equal(r.length, 120, JSON.stringify(r));
    const effetto7 = ["14", "20", "30", "40", "50", "51", "70"];
    assert.deepEqual(
      righe.map((r) => pos(r, 2, 3)),
      ["IB", ...effetto7, ...effetto7, "EF"],
    );
  });

  test("IB: SIA, ABI на кредитора, дата, носител, валута", () => {
    const ib = righe[0];
    assert.equal(pos(ib, 1, 1), " ");
    assert.equal(pos(ib, 4, 8), "AB123");
    assert.equal(pos(ib, 9, 13), "05428");
    assert.equal(pos(ib, 14, 19), "011226");
    assert.equal(pos(ib, 20, 39), "DR2026000001011226  ");
    assert.equal(pos(ib, 46, 104).trim(), "");
    assert.equal(pos(ib, 114, 114), "E");
    assert.equal(pos(ib, 116, 120), "00000");
  });

  test("14: номер по ред, падеж, 30000, сума и знак, двете банки, SIA", () => {
    const r = righe[1];
    assert.equal(pos(r, 4, 10), "0000001");
    assert.equal(pos(r, 23, 28), "310127");
    assert.equal(pos(r, 29, 33), "30000");
    assert.equal(pos(r, 34, 46), "0000000012301");
    assert.equal(pos(r, 47, 47), "-");
    assert.equal(pos(r, 48, 52), "05428", "ABI банка на кредитора");
    assert.equal(pos(r, 53, 57), "11101", "CAB банка на кредитора");
    assert.equal(pos(r, 58, 69), "000000123456", "сметка");
    assert.equal(pos(r, 70, 74), "03069", "ABI банка на длъжника");
    assert.equal(pos(r, 75, 79), "09400", "CAB банка на длъжника");
    assert.equal(pos(r, 92, 96), "AB123");
    assert.equal(pos(r, 97, 97), "4");
    assert.equal(pos(r, 120, 120), "E");
    assert.equal(pos(righe[8], 4, 10), "0000002", "вторият ефект");
  });

  test("20/30/40/50/51/70: кредитор, длъжник, адрес, основание, разписка", () => {
    const [, , r20, r30, r40, r50, r51, r70] = righe;
    for (const r of [r20, r30, r40, r50, r51, r70])
      assert.equal(pos(r, 4, 10), "0000001");
    assert.equal(pos(r20, 11, 34), campoAn("Ascensori Rossi S.r.l.", 24));
    assert.equal(pos(r30, 11, 40), campoAn("Condominio Via Verdi 3", 30));
    assert.equal(pos(r30, 71, 86), campoAn("97012345678", 16));
    assert.equal(pos(r40, 11, 40), campoAn("Via Verdi 3", 30));
    assert.equal(pos(r40, 41, 45), "20122");
    assert.equal(pos(r40, 46, 70), campoAn("Milano MI", 25));
    assert.equal(
      pos(r50, 11, 90),
      campoAn("Fattura FT-2026-0123 del 01/12/2026 - canone manutenzione", 80),
    );
    assert.equal(pos(r50, 101, 116), campoAn("01234567890", 16));
    assert.equal(pos(r51, 11, 20), "0202600001");
    assert.equal(pos(r51, 21, 40), campoAn("Ascensori Rossi S.r.l.", 20));
    assert.equal(pos(r70, 11, 120).trim(), "");
  });

  test("преливането във второто поле — по нормализирания текст (ß, NFD)", () => {
    // „ß“ става „SS“, а NFD губи комбиниращия знак: срязване на суровия низ
    // губи или повтаря знак на границата (преглед на C2).
    const nome = "Condominio Via Nizza ß Residenza Gli Ulivi";
    const coop = "Società Cooperativa Edilizia Ulivi Sud".normalize("NFD");
    const rif =
      "Fattura FT-2026-0001 del 01/12/2026 - Straße manutenzione ordinaria annuale";
    const [, , , r30a, , r50a] = generaFileRiba({
      creditore: CREDITORE,
      nomeSupporto: "X",
      dataCreazione: data,
      effetti: [
        {
          ...effetto(1, 100),
          riferimento: rif,
          debitore: { ...effetto(1, 100).debitore, denominazione: nome },
        },
      ],
    }).split("\r\n");
    assert.equal(pos(r30a, 11, 70), campoAn(nome, 60));
    assert.match(pos(r30a, 11, 70), /NIZZA SS RESIDENZA GLI ULIVI/);
    assert.equal(pos(r50a, 11, 90), campoAn(rif, 80));
    assert.match(pos(r50a, 11, 90), /STRASSE MANUTENZIONE/);
    const [, , , r30b] = generaFileRiba({
      creditore: CREDITORE,
      nomeSupporto: "X",
      dataCreazione: data,
      effetti: [
        {
          ...effetto(1, 100),
          debitore: { ...effetto(1, 100).debitore, denominazione: coop },
        },
      ],
    }).split("\r\n");
    assert.match(pos(r30b, 11, 70), /SOCIETA COOPERATIVA EDILIZIA ULIVI SUD/);
  });

  test("EF: повтаря IB; брой ефекти, сума, брой записи", () => {
    const ef = righe[righe.length - 1];
    const ib = righe[0];
    assert.equal(pos(ef, 4, 39), pos(ib, 4, 39));
    assert.equal(pos(ef, 46, 52), "0000002");
    assert.equal(pos(ef, 53, 67), "000000000024603");
    assert.equal(pos(ef, 68, 82), "000000000000000");
    assert.equal(pos(ef, 83, 89), "0000016");
    assert.equal(pos(ef, 114, 114), "E");
  });

  test("възпроизводимо: същият вход → същите байтове", () => {
    assert.equal(
      generaFileRiba({
        creditore: CREDITORE,
        nomeSupporto: "DR2026000001011226",
        dataCreazione: data,
        effetti: [effetto(1, 12301), effetto(2, 12302)],
      }),
      file,
    );
  });

  test("номерата по ред без пропуски; празна дистинта — отказ", () => {
    assert.throws(
      () =>
        generaFileRiba({
          creditore: CREDITORE,
          nomeSupporto: "X",
          dataCreazione: data,
          effetti: [effetto(1, 100), effetto(3, 100)],
        }),
      /progressiv/,
    );
    assert.throws(
      () =>
        generaFileRiba({
          creditore: CREDITORE,
          nomeSupporto: "X",
          dataCreazione: data,
          effetti: [],
        }),
      /vuota/,
    );
  });
});

describe("готовността (т. 6)", () => {
  const oggi = new Date("2026-12-01T10:00:00Z");
  test("всяка липса на длъжника — по име", () => {
    assert.deepEqual(erroriEffetto(effetto(1, 100), oggi), []);
    const e = effetto(1, 0);
    e.debitore = {
      denominazione: " ",
      codiceFiscale: null,
      indirizzo: null,
      cap: "201",
      citta: null,
      provincia: null,
      abi: null,
      cab: "9400",
    };
    e.scadenza = new Date("2026-11-30T10:00:00Z");
    assert.deepEqual(erroriEffetto(e, oggi), [
      "Importo da incassare nullo",
      "Scadenza già passata",
      "Nome del debitore mancante",
      "Codice fiscale del debitore mancante",
      "Indirizzo del debitore incompleto",
      "ABI e CAB della banca d'appoggio mancanti o non validi",
    ]);
  });
  test("кредиторът: SIA, IBAN, данъчен номер", () => {
    assert.deepEqual(erroriCreditore(CREDITORE), []);
    assert.deepEqual(
      erroriCreditore({
        ...CREDITORE,
        codiceSia: "AB1",
        iban: "IT61X0542811101000000123456",
        codiceFiscale: "",
      }),
      [
        "Codice SIA dell'azienda mancante o non valido (5 caratteri)",
        "IBAN dell'azienda mancante o non valido",
        "Codice fiscale o partita IVA dell'azienda mancante",
      ],
    );
  });
  test("номерът на разписката — от номера на фактурата, до 10 цифри", () => {
    assert.equal(numeroRicevuta("FT-2026-0123"), 20260123);
    assert.equal(numeroRicevuta("FT-2026-12345"), 202612345);
    assert.equal(numeroRicevuta("SENZA"), null);
  });
});

describe("автоматичният избор (преглед на C2)", () => {
  const riga = (i: number, problemi: string[] = []) => ({
    id: `f${i}`,
    problemi,
  });
  test("годните, по реда на списъка; непълните — не", () => {
    assert.deepEqual(
      propostaDistinta([riga(1), riga(2, ["ABI mancante"]), riga(3)]),
      { ids: ["f1", "f3"], oltre: 0 },
    );
  });
  test("не повече, отколкото действието приема; остатъкът се казва", () => {
    assert.equal(MASSIMO_EFFETTI_DISTINTA, 500);
    const righe = Array.from({ length: 503 }, (_, i) => riga(i));
    const p = propostaDistinta(righe);
    assert.equal(p.ids.length, 500);
    assert.equal(p.ids[499], "f499");
    assert.equal(p.oltre, 3);
  });
});
