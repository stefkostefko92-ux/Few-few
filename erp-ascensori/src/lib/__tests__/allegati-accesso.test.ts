// Прикаченият файл наследява правата на модула си (прегледът на Кодаджията, #558): ordini/[id] и
// rapportini/[id] искат TECNICO, затова OPERATORE не чете и не качва техните файлове.
import test from "node:test";
import assert from "node:assert/strict";
import { puoLeggereAllegati, puoScrivereAllegati } from "../allegati/accesso";

test("OPERATORE не чете прикачените към ордери и рапортини; TECNICO — да", () => {
  for (const e of ["ordini_lavoro", "rapportini"]) {
    assert.equal(puoLeggereAllegati("OPERATORE", e), false, e);
    assert.equal(puoLeggereAllegati("TECNICO", e), true, e);
  }
});

test("OPERATORE не качва към ордери и рапортини, дори когато базовото изискване е по-ниско", () => {
  assert.equal(puoScrivereAllegati("OPERATORE", "ordini_lavoro", "OPERATORE"), false);
  assert.equal(puoScrivereAllegati("TECNICO", "rapportini", "TECNICO"), true);
});

test("фактурите остават DIREZIONE+ (регресия)", () => {
  assert.equal(puoLeggereAllegati("TECNICO", "fatture"), false);
  assert.equal(puoLeggereAllegati("DIREZIONE", "fatture"), true);
});
