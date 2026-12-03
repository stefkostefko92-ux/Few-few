// Ключовете на печата и снимката на показаното (docs/spec/rapporto-intervento.md, т. 2, 6).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  chiaviDaEnv,
  motivoFirmaDisattivata,
  istantaneaDa,
} from "@/lib/rapporto/conferma";
import { kidDi } from "@/lib/rapporto/sigillo";

const K = "s".repeat(40);
const P = "p".repeat(40);

describe("le chiavi del sigillo", () => {
  test("solo una chiave lunga e diversa dalle altre firma; la precedente serve solo a verificare", () => {
    assert.deepEqual(chiaviDaEnv({ CHIAVE_SIGILLO: K }), {
      attuale: K,
      precedente: undefined,
    });
    assert.deepEqual(
      chiaviDaEnv({ CHIAVE_SIGILLO: K, CHIAVE_SIGILLO_PRECEDENTE: P }),
      { attuale: K, precedente: P },
    );
    for (const env of [
      {},
      { CHIAVE_SIGILLO: "corta" },
      { CHIAVE_SIGILLO: K, AUDIT_HMAC_KEY: K },
      { CHIAVE_SIGILLO: K, SESSION_SECRET: K },
    ])
      assert.equal(chiaviDaEnv(env).attuale, undefined, JSON.stringify(env));
    // Предишната — само ако е дълга и различна от сегашната.
    assert.equal(
      chiaviDaEnv({ CHIAVE_SIGILLO: K, CHIAVE_SIGILLO_PRECEDENTE: K })
        .precedente,
      undefined,
    );
    assert.equal(
      chiaviDaEnv({ CHIAVE_SIGILLO: K, CHIAVE_SIGILLO_PRECEDENTE: "x" })
        .precedente,
      undefined,
    );
  });

  test("firma disattivata: senza chiave, o con una chiave che nessun sigillo conosce mentre sigilli ce ne sono", () => {
    assert.equal(motivoFirmaDisattivata({}, []), "chiave_assente");
    assert.equal(motivoFirmaDisattivata({ attuale: K }, []), null);
    assert.equal(motivoFirmaDisattivata({ attuale: K }, [kidDi(K)]), null);
    // Нов ключ по погрешка (нов `.env` без бекъпа): старите печати биха станали „impossibile“ — спира.
    assert.equal(
      motivoFirmaDisattivata({ attuale: K }, [kidDi(P)]),
      "chiave_sconosciuta",
    );
    // Ротация: новият ключ подписва, предишният още проверява старите печати.
    assert.equal(
      motivoFirmaDisattivata({ attuale: K, precedente: P }, [kidDi(P)]),
      null,
    );
  });
});

describe("l'istantanea", () => {
  test("ciò che si vede: impianto, tecnico, ordine, materiali in ordine, ruolo", () => {
    const i = istantaneaDa(
      {
        impianto: {
          matricola: "MI-1",
          indirizzo: "Via Roma 1",
          comune: "Milano",
        },
        tecnico: { nome: "Luca", cognome: "Bianchi" },
        ordineLavoro: { numero: "ODL-1", oggetto: "Guasto" },
        materialiUsati: [
          { quantita: 2, articolo: { codice: "A", nome: "Fune" } },
          { quantita: 1, articolo: { codice: "B", nome: "Bottone" } },
        ],
      },
      "  Amministratore ",
    );
    assert.deepEqual(i, {
      impianto: { matricola: "MI-1", indirizzo: "Via Roma 1, Milano" },
      tecnico: "Luca Bianchi",
      ordine: { numero: "ODL-1", oggetto: "Guasto" },
      materiali: [
        { codice: "A", nome: "Fune", quantita: "2" },
        { codice: "B", nome: "Bottone", quantita: "1" },
      ],
      ruoloFirmatario: "Amministratore",
    });
  });

  test("senza impianto, tecnico o ruolo: null, non stringhe vuote", () => {
    const i = istantaneaDa(
      {
        impianto: null,
        tecnico: null,
        ordineLavoro: { numero: "ODL-2", oggetto: "X" },
        materialiUsati: [],
      },
      " ",
    );
    assert.equal(i.impianto, null);
    assert.equal(i.tecnico, null);
    assert.equal(i.ruoloFirmatario, null);
    assert.equal(
      istantaneaDa(
        {
          impianto: { matricola: "M", indirizzo: null, comune: null },
          tecnico: null,
          ordineLavoro: { numero: "O", oggetto: "X" },
          materialiUsati: [],
        },
        null,
      ).impianto?.indirizzo,
      "",
    );
  });
});
