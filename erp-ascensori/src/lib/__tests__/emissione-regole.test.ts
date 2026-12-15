// Кога черновата не се издава на пакет — docs/spec/canoni-istat.md, част 1.

import { test } from "node:test";
import assert from "node:assert/strict";
import { motiviBloccanti } from "../emissione-regole";

test("нулев тотал и получател, различен от кондоминиума на договора", () => {
  const base = {
    totaleLordo: "366.00",
    condominioId: "c1",
    contratto: { condominioId: "c1" },
  };
  assert.deepEqual(motiviBloccanti(base), []);
  assert.deepEqual(
    motiviBloccanti({ ...base, contratto: null, condominioId: null }),
    [],
    "фактура не по договор — по своя получател",
  );
  assert.deepEqual(
    motiviBloccanti({ ...base, contratto: { condominioId: null } }),
    [],
    "договор без кондоминиум",
  );
  const [zero] = motiviBloccanti({ ...base, totaleLordo: "0.00" });
  assert.match(zero, /zero/);
  const [neg] = motiviBloccanti({ ...base, totaleLordo: "-1" });
  assert.match(neg, /negativo/);
  const [cond] = motiviBloccanti({ ...base, condominioId: null });
  assert.match(cond, /condominio del contratto/);
  assert.equal(
    motiviBloccanti({ ...base, condominioId: "c2" }).length,
    1,
    "друг кондоминиум",
  );
});
