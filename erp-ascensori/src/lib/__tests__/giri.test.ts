// Обиколки по зони — docs/spec/giri.md, т. 2, 3, 5.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  zonaDi,
  SENZA_ZONA,
  indirizzoCompleto,
  raggruppaPerZona,
  percorsiMaps,
  MAX_TAPPE,
  type Visita,
} from "../giri";

const v = (x: Partial<Visita>): Visita => ({
  id: "o",
  numero: "ODL",
  data: new Date("2026-12-10T08:00:00Z"),
  tecnicoId: null,
  matricola: "M",
  comune: null,
  indirizzo: null,
  condominio: null,
  ...x,
});

describe("зоната", () => {
  test("общината на импианта, иначе градът на кондоминиума, иначе без зона", () => {
    assert.equal(zonaDi(v({ comune: "Milano" })), "Milano");
    assert.equal(
      zonaDi(
        v({
          condominio: { indirizzo: "Via Roma 1", citta: "Monza", cap: "20900" },
        }),
      ),
      "Monza",
    );
    assert.equal(zonaDi(v({})), SENZA_ZONA);
    assert.equal(zonaDi(v({ comune: "  " })), SENZA_ZONA);
  });
  test("главни букви и интервали не правят нова зона", () => {
    assert.equal(zonaDi(v({ comune: " MILANO " })), "Milano");
    assert.equal(
      zonaDi(v({ comune: "sesto san giovanni" })),
      "Sesto San Giovanni",
    );
  });
});

describe("адресът", () => {
  test("на импианта с общината; иначе на кондоминиума с CAP и град", () => {
    assert.equal(
      indirizzoCompleto(v({ indirizzo: "Via Torino 8", comune: "Milano" })),
      "Via Torino 8, Milano",
    );
    assert.equal(
      indirizzoCompleto(
        v({
          condominio: {
            indirizzo: "Viale dei Giardini 25",
            citta: "Monza",
            cap: "20900",
          },
        }),
      ),
      "Viale dei Giardini 25, 20900 Monza",
    );
    assert.equal(indirizzoCompleto(v({})), null);
    // Адресът често вече съдържа града: „…, Milano, Milano" е грешка
    // (видяна на снимката на демото).
    assert.equal(
      indirizzoCompleto(
        v({ indirizzo: "Via Torino 8, Milano", comune: "Milano" }),
      ),
      "Via Torino 8, Milano",
    );
    assert.equal(
      indirizzoCompleto(
        v({ indirizzo: "Via Torino 8, MILANO — scala B", comune: "Milano" }),
      ),
      "Via Torino 8, MILANO — scala B",
    );
  });
});

describe("групиране и ред", () => {
  test("зоните по азбучен ред, „без зона“ накрая; в зоната — по адрес, после по дата", () => {
    const g = raggruppaPerZona([
      v({
        id: "1",
        comune: "Milano",
        indirizzo: "Via Torino 8",
        data: new Date("2026-12-12"),
      }),
      v({ id: "2", comune: "Monza", indirizzo: "Via Italia 3" }),
      v({ id: "3", comune: "milano", indirizzo: "Corso Buenos Aires 1" }),
      v({ id: "4" }),
      v({
        id: "5",
        comune: "Milano",
        indirizzo: "Via Torino 8",
        data: new Date("2026-12-02"),
      }),
    ]);
    assert.deepEqual(
      g.map((z) => z.zona),
      ["Milano", "Monza", SENZA_ZONA],
    );
    // „Без зона“ отпред във входа — пак накрая.
    assert.deepEqual(
      raggruppaPerZona([
        v({ id: "4" }),
        v({ id: "2", comune: "Monza" }),
        v({ id: "6" }),
        v({ id: "1", comune: "Milano" }),
      ]).map((z) => z.zona),
      ["Milano", "Monza", SENZA_ZONA],
    );
    assert.deepEqual(
      g[0].visite.map((x) => x.id),
      ["3", "5", "1"],
    );
    assert.equal(g[0].daAssegnare, 3);
  });
});

describe("маршрутът в Maps", () => {
  test("най-много 9 спирки на връзка, адресите кодирани и в реда си", () => {
    assert.equal(MAX_TAPPE, 9);
    const indirizzi = Array.from(
      { length: 11 },
      (_, i) => `Via Roma ${i + 1}, Milano`,
    );
    const u = percorsiMaps(indirizzi);
    assert.equal(u.length, 2);
    const primo = new URL(u[0]);
    assert.equal(
      primo.origin + primo.pathname,
      "https://www.google.com/maps/dir/",
    );
    assert.equal(primo.searchParams.get("api"), "1");
    assert.equal(primo.searchParams.get("destination"), "Via Roma 9, Milano");
    assert.equal(
      primo.searchParams.get("waypoints"),
      Array.from({ length: 8 }, (_, i) => `Via Roma ${i + 1}, Milano`).join(
        "|",
      ),
    );
    const secondo = new URL(u[1]);
    assert.equal(
      secondo.searchParams.get("destination"),
      "Via Roma 11, Milano",
    );
    assert.equal(secondo.searchParams.get("waypoints"), "Via Roma 10, Milano");
  });
  test("една спирка — без waypoints; празно — няма връзка", () => {
    const [u] = percorsiMaps(["Piazza Duomo 1, Milano"]);
    assert.equal(new URL(u).searchParams.get("waypoints"), null);
    assert.deepEqual(percorsiMaps([]), []);
  });
  test("знак | в адреса не разцепва спирката", () => {
    const [u] = percorsiMaps(["Via A | B, Milano", "Via C, Milano"]);
    assert.equal(new URL(u).searchParams.get("waypoints"), "Via A / B, Milano");
  });
});
