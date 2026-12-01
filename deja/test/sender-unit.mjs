// Кой може да праща кое съобщение до background (прегледът на Кодаджията и Хромаджията, #559).
// Content script-ът (уеб страница) — само deja:page и deja:active, и то с адреса на СВОЯ кадър;
// всичко останало (изчистване, износ, отметки, търсене…) — само от страниците на разширението.
import assert from 'node:assert/strict';
import { gateMessage } from '../src/lib/sender-gate.js';

const ORIGIN = 'chrome-extension://abc/';
const ext = { id: 'abc', url: 'chrome-extension://abc/search.html' };
const page = { id: 'abc', url: 'https://example.org/a', tab: { id: 7 } };
const alien = { id: 'other', url: 'chrome-extension://other/x.html' };

let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`✅ ${name}`); };

t('страница на разширението — всичко', () => {
  assert.deepEqual(gateMessage({ type: 'deja:clear' }, ext, 'abc', ORIGIN), { type: 'deja:clear' });
  assert.ok(gateMessage({ type: 'deja:memory:export' }, ext, 'abc', ORIGIN));
});
t('content script — без привилегировани съобщения', () => {
  for (const type of ['deja:clear', 'deja:memory:export', 'deja:memory:import', 'deja:bookmarks:enable', 'deja:search', 'deja:memory:delete']) {
    assert.equal(gateMessage({ type }, page, 'abc', ORIGIN), null, type);
  }
});
t('content script — deja:page с адреса на кадъра, не с подадения', () => {
  const m = gateMessage({ type: 'deja:page', url: 'https://bank.example/', text: 'x' }, page, 'abc', ORIGIN);
  assert.equal(m.url, 'https://example.org/a');
  assert.equal(gateMessage({ type: 'deja:active', url: 'https://evil/' }, page, 'abc', ORIGIN).url, 'https://example.org/a');
});
t('content script не подава свой urlKey (ключът се смята от адреса на кадъра)', () => {
  const m = gateMessage({ type: 'deja:page', url: 'x', urlKey: 'https://bank.example/#clip-1', text: 'x' }, page, 'abc', ORIGIN);
  assert.equal(m.urlKey, undefined);
});
t('чуждо разширение и празно съобщение — нищо', () => {
  assert.equal(gateMessage({ type: 'deja:page' }, alien, 'abc', ORIGIN), null);
  assert.equal(gateMessage(null, ext, 'abc', ORIGIN), null);
});
console.log(`\n✅ sender-gate: ${n} проверки`);
