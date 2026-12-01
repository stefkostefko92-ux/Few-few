// Складът в буса — docs/spec/magazzino-furgone.md, т. 1–4.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  erroreTrasferimento,
  rettificaInventario,
  fonteMateriale,
  normalizzaBarcode,
  MIN_MOTIVO_INVENTARIO,
} from "../furgone";

describe("трансферът (т. 1)", () => {
  test("количество ≥ 1, цяло; източникът не слиза под нула", () => {
    assert.equal(erroreTrasferimento(5, 10), null);
    assert.equal(erroreTrasferimento(10, 10), null);
    assert.equal(
      erroreTrasferimento(11, 10),
      "Quantità non disponibile: disponibili 10",
    );
    for (const q of [0, -1, 1.5])
      assert.equal(
        erroreTrasferimento(q, 10),
        "Quantità non valida",
        String(q),
      );
  });
});

describe("инвентаризацията (т. 2)", () => {
  test("разликата е корекцията; без разлика — нищо", () => {
    assert.equal(rettificaInventario(10, 7), -3);
    assert.equal(rettificaInventario(3, 8), 5);
    assert.equal(rettificaInventario(4, 4), 0);
    assert.equal(MIN_MOTIVO_INVENTARIO, 5);
  });
  test("преброеното — цяло, ≥ 0", () => {
    assert.throws(() => rettificaInventario(4, -1), /non valida/);
    assert.throws(() => rettificaInventario(4, 2.5), /non valida/);
  });
});

describe("източникът на материала (т. 3)", () => {
  test("бусът на техника, ако стига; иначе централният", () => {
    assert.deepEqual(fonteMateriale({ id: "v1", disponibile: 5 }, 3), {
      automezzoId: "v1",
    });
    assert.deepEqual(fonteMateriale({ id: "v1", disponibile: 2 }, 3), {
      automezzoId: null,
    });
    assert.deepEqual(fonteMateriale(null, 3), { automezzoId: null });
  });
});

describe("баркодът (т. 4)", () => {
  test("без интервали и управляващи знаци; празно → null", () => {
    assert.equal(normalizzaBarcode(" 8001234567890\n"), "8001234567890");
    assert.equal(normalizzaBarcode("fun-d10"), "FUN-D10");
    assert.equal(normalizzaBarcode("   "), null);
    assert.equal(normalizzaBarcode("x".repeat(65)), null);
  });
});
