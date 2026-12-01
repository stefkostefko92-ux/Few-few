import test from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { qrPng, qrPngDataUrl, urlImpianto, basePubblica } from "../qr";
import { ritornoSicuro, RITORNO_PREDEFINITO } from "../ritorno";

// PNG, не SVG — правилото на собственика „никога SVG“ (04.11.2026; и наличният — 27.11). Растерът е с
// цели пиксели на модул, а при печат CSS `image-rendering: pixelated` пази ръбовете остри.
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = (png: Buffer) => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
/** Сурови редове (сиво, 8 бита, филтър 0) от всички IDAT парчета. */
function pixel(png: Buffer, x: number, y: number): number {
  const parti: Buffer[] = [];
  for (let o = 8; o < png.length; ) {
    const len = png.readUInt32BE(o);
    const tipo = png.toString("latin1", o + 4, o + 8);
    if (tipo === "IDAT") parti.push(png.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parti));
  const { w } = ihdr(png);
  return raw[y * (w + 1) + 1 + x];
}

test("QR-ът е валиден PNG с квадратно платно", () => {
  const png = qrPng("https://erp.azienda.it/i/ASC-001");
  assert.ok(png.subarray(0, 8).equals(PNG_SIG), "подпис на PNG");
  const { w, h } = ihdr(png);
  assert.equal(w, h, "кодът трябва да е квадратен");
  assert.equal(png.toString("latin1", png.length - 8, png.length - 4), "IEND");
});

test("модулите са черни, тихата зона — бяла", () => {
  const png = qrPng("test", { modulo: 4, margine: 4 });
  assert.equal(pixel(png, 0, 0), 255, "тихата зона");
  // горният ляв ъгъл на търсещия шаблон е тъмен модул
  assert.equal(pixel(png, 16, 16), 0);
  assert.equal(pixel(png, 19, 19), 0, "целият модул е 4×4 пиксела");
});

test("по-дълги данни дават по-голям код", () => {
  assert.ok(ihdr(qrPng("x".repeat(200))).w > ihdr(qrPng("x")).w);
});

test("тихата зона е част от платното", () => {
  // Под 4 модула много четци не хващат кода — затова е стойност по подразбиране.
  const conMargine = ihdr(qrPng("test", { modulo: 4 })).w;
  const senza = ihdr(qrPng("test", { modulo: 4, margine: 0 })).w;
  assert.equal(conMargine - senza, 8 * 4, "по 4 модула от двете страни");
});

test("празни данни се отказват, вместо да дадат празен код", () => {
  assert.throws(() => qrPng(""));
});

test("data URL за <img> — само PNG", () => {
  assert.match(qrPngDataUrl("test"), /^data:image\/png;base64,iVBORw0KGgo/);
});

test("адресът сочи матриколата и е екраниран", () => {
  assert.equal(
    urlImpianto("https://erp.it", "ASC-001"),
    "https://erp.it/i/ASC-001",
  );
  // Наклонена черта в матрикола иначе би отворила друг път.
  assert.equal(urlImpianto("https://erp.it", "A/B"), "https://erp.it/i/A%2FB");
  // Двойна черта от небрежна конфигурация не бива да стига до стикера.
  assert.equal(urlImpianto("https://erp.it/", "X"), "https://erp.it/i/X");
});

test("връщането след вход пуска само вътрешни пътища", () => {
  assert.equal(ritornoSicuro("/i/ASC-001"), "/i/ASC-001");
  assert.equal(ritornoSicuro("/ordini?stato=EMESSO"), "/ordini?stato=EMESSO");
});

test("отвореното пренасочване се спира", () => {
  // Класиката: изглежда като път, а браузърът го праща навън.
  assert.equal(ritornoSicuro("//evil.example"), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro("/\\evil.example"), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro("https://evil.example"), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro("javascript:alert(1)"), RITORNO_PREDEFINITO);
  // Управляващ знак, който браузърът отрязва, преди да тълкува адреса.
  assert.equal(ritornoSicuro("/	/evil.example"), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro(" //evil.example"), RITORNO_PREDEFINITO);
  // Цикъл обратно към входа.
  assert.equal(ritornoSicuro("/login"), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro(null), RITORNO_PREDEFINITO);
  assert.equal(ritornoSicuro(""), RITORNO_PREDEFINITO);
});

// ── Публичната база на адресите ─────────────────────────────────────────────

test("базата идва от APP_URL и НЕ носи наклонена черта накрая", () => {
  // Сгрешена база значи стотици преправени стикери: адресът е отпечатан върху
  // лепенка на уредбата, не се сменя от екрана.
  const vecchio = process.env.APP_URL;
  try {
    process.env.APP_URL = "https://erp.azienda.it/";
    assert.equal(basePubblica(), "https://erp.azienda.it");
    process.env.APP_URL = "https://erp.azienda.it///";
    assert.equal(basePubblica(), "https://erp.azienda.it");
    process.env.APP_URL = "https://erp.azienda.it";
    assert.equal(basePubblica(), "https://erp.azienda.it");
    // Липсваща стойност дава ОТНОСИТЕЛЕН адрес — работи в разработка и личи
    // веднага, вместо да отпечата „undefined/i/ASC-001".
    delete process.env.APP_URL;
    assert.equal(basePubblica(), "");
    assert.equal(urlImpianto(basePubblica(), "ASC-001"), "/i/ASC-001");
  } finally {
    if (vecchio === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = vecchio;
  }
});
