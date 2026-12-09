// Връзката с Rilievi — docs/spec/rilievi.md, критерий 1.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  cifra,
  decifra,
  cifraturaDisponibile,
  LUNGHEZZA_MINIMA_SEGRETO,
} from "../cifratura";
import {
  RILIEVI_URL_PREDEFINITO,
  SCOPO_CHIAVE_RILIEVI,
  urlRilievi,
  chiaveRilieviValida,
  prefissoChiave,
  normalizzaMatricola,
  elencoSchedeSchema,
  schedaSchema,
  scegliScheda,
  differenzeRilievo,
  valoriDaApplicare,
  CAMPI_RILIEVO,
  linkRicerca,
  linkScheda,
  linkNuovoRilievo,
} from "../rilievi";

const SEGRETO = "s".repeat(32);
const CHIAVE = `rk_abcdef123456_${"A".repeat(43)}`;

describe("шифроването", () => {
  test("кръгово; всяко шифроване е различно (IV)", () => {
    const a = cifra(CHIAVE, "rilievi-api-v1", SEGRETO);
    const b = cifra(CHIAVE, "rilievi-api-v1", SEGRETO);
    assert.notEqual(a, b);
    assert.ok(!a.includes(CHIAVE));
    assert.match(a, /^v1:/);
    assert.equal(decifra(a, "rilievi-api-v1", SEGRETO), CHIAVE);
  });
  test("друга цел, друг ключ, подменен текст → грешка, не боклук", () => {
    const a = cifra(CHIAVE, "rilievi-api-v1", SEGRETO);
    assert.throws(() => decifra(a, "altro-scopo", SEGRETO));
    assert.throws(() => decifra(a, "rilievi-api-v1", "t".repeat(32)));
    const [v, iv, tag, ct] = a.split(":");
    const altro = Buffer.from(ct, "base64");
    altro[0] ^= 1;
    assert.throws(() =>
      decifra(
        [v, iv, tag, altro.toString("base64")].join(":"),
        "rilievi-api-v1",
        SEGRETO,
      ),
    );
    assert.throws(() => decifra("v0:x", "rilievi-api-v1", SEGRETO));
  });
  test("съкратен tag или IV с друга дължина → грешка", () => {
    // GCM проверява и префикс на tag-а: 4 байта от истинския минават, ако
    // дължината не е заключена — фалшификация с шанс 2^-32 вместо 2^-128.
    const a = cifra(CHIAVE, "rilievi-api-v1", SEGRETO);
    const [v, iv, tag, ct] = a.split(":");
    const corto = Buffer.from(tag, "base64").subarray(0, 4).toString("base64");
    assert.throws(() =>
      decifra([v, iv, corto, ct].join(":"), "rilievi-api-v1", SEGRETO),
    );
    const ivLungo = Buffer.alloc(16).toString("base64");
    assert.throws(() =>
      decifra([v, ivLungo, tag, ct].join(":"), "rilievi-api-v1", SEGRETO),
    );
  });
  test("без достатъчно дълъг таен ключ в средата — изключено", () => {
    assert.equal(LUNGHEZZA_MINIMA_SEGRETO, 32);
    assert.equal(cifraturaDisponibile(SEGRETO), true);
    assert.equal(cifraturaDisponibile("corto"), false);
    assert.equal(cifraturaDisponibile(undefined), false);
    assert.throws(() => cifra("x", "s", "corto"));
  });
});

describe("адресът и ключът", () => {
  test("адресът: https; http само за localhost; без наклонена черта накрая", () => {
    assert.equal(urlRilievi(undefined), RILIEVI_URL_PREDEFINITO);
    // Целта на шифроването е договор с вече записаните ключове.
    assert.equal(SCOPO_CHIAVE_RILIEVI, "rilievi-api-v1");
    assert.equal(urlRilievi("https://r.example.it/"), "https://r.example.it");
    assert.equal(
      urlRilievi("http://127.0.0.1:47811"),
      "http://127.0.0.1:47811",
    );
    assert.equal(urlRilievi("http://localhost:4330/"), "http://localhost:4330");
    assert.equal(urlRilievi("http://rilievi.example.it"), null);
    assert.equal(urlRilievi("ftp://x"), null);
    assert.equal(urlRilievi("non un url"), null);
  });
  test("ключът — форматът на Rilievi; показва се само префиксът", () => {
    assert.equal(chiaveRilieviValida(CHIAVE), true);
    assert.equal(chiaveRilieviValida(` ${CHIAVE} `), false);
    assert.equal(chiaveRilieviValida("rk_ABC_x"), false);
    assert.equal(
      chiaveRilieviValida(`rk_abcdef123456_${"A".repeat(42)}`),
      false,
    );
    assert.equal(prefissoChiave(CHIAVE), "rk_abcdef123456_…");
  });
  test("връзките: търсене по матрикула и картата", () => {
    assert.equal(
      linkRicerca("https://r.it", "MI 2019/42"),
      "https://r.it/schede?q=MI%202019%2F42",
    );
    assert.equal(
      linkScheda("https://r.it", "c123"),
      "https://r.it/schede/c123",
    );
    // Етап 2: нов оглед с попълнени матрикула и адрес; без адрес — само матрикулата.
    assert.equal(
      linkNuovoRilievo("https://r.it", {
        matricola: "MI 2019/42",
        indirizzo: "Via Roma 1, Milano",
      }),
      "https://r.it/schede/nuova?matricola=MI+2019%2F42&indirizzo=Via+Roma+1%2C+Milano",
    );
    assert.equal(
      linkNuovoRilievo("https://r.it", { matricola: "MI-1", indirizzo: null }),
      "https://r.it/schede/nuova?matricola=MI-1",
    );
    // Етап 3 (път A): и техническите данни, с имената на полетата в Rilievi;
    // празно, нецяло или отрицателно число не тръгва.
    assert.equal(
      linkNuovoRilievo("https://r.it", {
        matricola: "MI-1",
        indirizzo: null,
        marca: " Otis ",
        portata: 630,
        persone: 8,
        fermate: 6,
        anno: 1998,
      }),
      "https://r.it/schede/nuova?matricola=MI-1&marca=Otis&portataKg=630&capienzaPersone=8&fermate=6&annoInstallazione=1998",
    );
    assert.equal(
      linkNuovoRilievo("https://r.it", {
        matricola: "MI-1",
        marca: "",
        portata: 630.5,
        persone: -1,
        fermate: null,
        anno: undefined,
      }),
      "https://r.it/schede/nuova?matricola=MI-1",
    );
  });
});

describe("картата и разликите", () => {
  test("матрикулата — без регистър и интервали", () => {
    assert.equal(normalizzaMatricola(" mi 2019-0042 "), "MI2019-0042");
    assert.equal(normalizzaMatricola(null), "");
  });
  test("схемата на отговора отказва чужда форма", () => {
    assert.equal(
      elencoSchedeSchema.safeParse({ totale: 1, schede: [{ id: 1 }] }).success,
      false,
    );
    assert.equal(
      schedaSchema.safeParse({ id: "x", campi: "no" }).success,
      false,
    );
    assert.equal(
      elencoSchedeSchema.safeParse({
        totale: 1,
        pagina: 1,
        pagine: 1,
        schede: [
          {
            id: "c1",
            matricola: "MI1",
            indirizzo: null,
            marca: "Otis",
            data: "2026-11-30",
            aggiornataIl: "2026-11-30T10:00:00.000Z",
          },
        ],
      }).success,
      true,
    );
  });
  test("точното съвпадение по матрикула; при няколко — най-скоро обновената", () => {
    const r = (id: string, matricola: string | null, quando: string) => ({
      id,
      matricola,
      aggiornataIl: quando,
    });
    const s = scegliScheda(
      [
        r("a", "MI-1", "2026-01-01T00:00:00Z"),
        r("b", "mi-1 ", "2026-06-01T00:00:00Z"),
        r("c", "MI-10", "2026-12-01T00:00:00Z"),
        r("d", null, "2026-12-01T00:00:00Z"),
      ],
      "MI-1",
    );
    assert.deepEqual(s, { id: "b", altre: 1 });
    assert.equal(
      scegliScheda([r("c", "MI-10", "2026-12-01T00:00:00Z")], "MI-1"),
      null,
    );
  });
  test("разликите: числата от текст, празното в Rilievi не се предлага, еднаквото — също", () => {
    assert.deepEqual(
      CAMPI_RILIEVO.map((c) => c.campo),
      ["marca", "portata", "persone", "fermate", "anno", "indirizzo"],
    );
    const d = differenzeRilievo(
      {
        marca: "Otis",
        portata: 480,
        persone: 6,
        fermate: null,
        anno: 1998,
        indirizzo: "Via Verdi 3",
      },
      {
        marca: " otis ",
        portataKg: "630",
        capienzaPersone: 8,
        fermate: 5,
        annoInstallazione: 1998,
        indirizzo: null,
      },
    );
    assert.deepEqual(d, [
      {
        campo: "portata",
        etichetta: "Portata (kg)",
        attuale: "480",
        rilievo: "630",
      },
      { campo: "persone", etichetta: "Persone", attuale: "6", rilievo: "8" },
      { campo: "fermate", etichetta: "Fermate", attuale: "", rilievo: "5" },
    ]);
  });
  test("стойностите за запис — само избраните и само валидните", () => {
    assert.deepEqual(
      valoriDaApplicare(
        {
          portataKg: "630",
          capienzaPersone: 8,
          marca: "KONE",
          annoInstallazione: "x",
        },
        ["portata", "marca", "anno", "inesistente"],
      ),
      { portata: 630, marca: "KONE" },
    );
  });
});
