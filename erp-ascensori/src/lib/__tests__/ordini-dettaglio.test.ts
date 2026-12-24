// Детайлът на ордер се вижда от TECNICO+: вложеният служител носи само име (прегледът на Кодаджията,
// #558) — costoOrario е DIREZIONE (entities.ts, riservati), codiceFiscale — лични данни на колегата.
import test from "node:test";
import assert from "node:assert/strict";
import { includeDettaglioOrdine } from "../ordini/dettaglio";

test("техникът: само id, име и фамилия — без costoOrario и codiceFiscale", () => {
  assert.deepEqual(Object.keys(includeDettaglioOrdine.tecnico.select).sort(), ["cognome", "id", "nome"]);
});

test("подизпълнителят и екипът: само име, без ДДС номер, контакти и бележки", () => {
  assert.deepEqual(Object.keys(includeDettaglioOrdine.cottimista.select).sort(), ["id", "ragioneSociale"]);
  assert.deepEqual(Object.keys(includeDettaglioOrdine.squadra.select).sort(), ["id", "nome"]);
});

test("предложението: номер, без сумите (TECNICO не вижда цените)", () => {
  assert.deepEqual(Object.keys(includeDettaglioOrdine.preventivo.select), ["numero"]);
});
