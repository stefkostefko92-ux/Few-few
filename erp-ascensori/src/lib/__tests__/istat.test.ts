// Актуализация на абонаментите по ISTAT — docs/spec/canoni-istat.md, част 2.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITE_VARIAZIONE_BP,
  CANONE_MASSIMO_CENTS,
  variazioneInBp,
  canoneAdeguato,
  riferimentoIstatSchema,
  annoIstatSchema,
  quotaIstatSchema,
  annoIstatAmmesso,
} from "../istat";

describe("изменението (т. 1)", () => {
  test("запетая или точка, до две десетични, в базисни точки", () => {
    assert.equal(LIMITE_VARIAZIONE_BP, 2000);
    assert.equal(variazioneInBp("1,3"), 130);
    assert.equal(variazioneInBp("1.25"), 125);
    assert.equal(variazioneInBp(" -0,4 "), -40);
    assert.equal(variazioneInBp("0"), 0);
    assert.equal(variazioneInBp("20"), 2000);
    assert.equal(variazioneInBp("-20,00"), -2000);
  });
  test("отказ: три десетични, извън ±20 %, не-число", () => {
    for (const v of ["1,234", "20,01", "-21", "abc", "", "1,2,3", "+-1"])
      assert.equal(variazioneInBp(v), null, v);
  });
});

describe("новият абонамент (т. 2)", () => {
  test("квота 100 и 75, в цели центове", () => {
    // 1 200,00 € × 1,30 % = 15,60 €
    assert.equal(canoneAdeguato(120_000, 130, 100, true), 121_560);
    // 75 % от 1,30 % = 0,975 % → 11,70 €
    assert.equal(canoneAdeguato(120_000, 130, 75, true), 121_170);
  });
  test("half-up по абсолютната стойност, и при спад", () => {
    // 333,33 € × 1,5 % = 4,99995 € → 5,00 €
    assert.equal(canoneAdeguato(33_333, 150, 100, true), 33_833);
    // 333,33 € × −1,5 % = −4,99995 € → −5,00 € (не −4,99)
    assert.equal(canoneAdeguato(33_333, -150, 100, false), 32_833);
    // точно половин цент: 1,00 € × 0,5 % = 0,005 € → 0,01 €
    assert.equal(canoneAdeguato(100, 50, 100, true), 101);
    assert.equal(canoneAdeguato(100, -50, 100, false), 99);
  });
  test("„solo aumento“ при спад, нула и големи суми", () => {
    assert.equal(canoneAdeguato(120_000, -40, 100, true), 120_000);
    assert.equal(canoneAdeguato(0, 130, 100, true), 0);
    assert.equal(canoneAdeguato(120_000, 0, 100, true), 120_000);
    // Таванът на формата на договора: 99 999 999,99 €; големите числа —
    // без загуба на точност (BigInt), проверката за тавана е отделна.
    assert.equal(CANONE_MASSIMO_CENTS, 9_999_999_999);
    assert.equal(
      canoneAdeguato(CANONE_MASSIMO_CENTS, 2000, 100, true),
      11_999_999_999,
    );
  });
});

describe("годината и квотата (т. 3, клаузата)", () => {
  test("година 2000–2100; квота 1–100, цяло число", () => {
    assert.equal(annoIstatSchema.parse(2026), 2026);
    for (const a of [1999, 2101, 2026.5])
      assert.equal(annoIstatSchema.safeParse(a).success, false, String(a));
    assert.equal(quotaIstatSchema.parse(75), 75);
    for (const q of [0, 101, -5, 50.5])
      assert.equal(quotaIstatSchema.safeParse(q).success, false, String(q));
  });
});

describe("годината не е в бъдещето", () => {
  test("по календара на Рим, и около Нова година", () => {
    const ora = new Date("2026-12-01T10:00:00Z");
    assert.equal(annoIstatAmmesso(2026, ora), true);
    assert.equal(annoIstatAmmesso(2025, ora), true);
    assert.equal(annoIstatAmmesso(2027, ora), false);
    // 31.12 23:30 UTC = 1.01 00:30 в Рим: новата година вече е започнала
    assert.equal(
      annoIstatAmmesso(2027, new Date("2026-12-31T23:30:00Z")),
      true,
    );
  });
});

describe("отправката (т. 3)", () => {
  test("3–80 знака, подрязана", () => {
    assert.equal(
      riferimentoIstatSchema.parse("  FOI set. 2026 / set. 2025 "),
      "FOI set. 2026 / set. 2025",
    );
    assert.equal(riferimentoIstatSchema.safeParse("ab").success, false);
    assert.equal(
      riferimentoIstatSchema.safeParse("x".repeat(81)).success,
      false,
    );
  });
});
