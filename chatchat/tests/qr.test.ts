// QR кодът (TOTP и етикетът на таблото) е PNG, не SVG — правилото на собственика „никога SVG“
// (04.11; и наличния — 27.11). UI го показва като <img src="data:image/png;base64,…">.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qrPng } from '../src/qr.js';

test('qrPng връща PNG data URL (сигнатурата на PNG), не SVG', async () => {
  const url = await qrPng('otpauth://totp/ChatChat:tecnico@example.it?secret=JBSWY3DPEHPK3PXP');
  assert.match(url, /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.doesNotMatch(url, /svg/i);
});

test('qrPng е достатъчно едър за печат на етикет (поне 200 px)', async () => {
  const url = await qrPng('https://chatchat.carbonstealth.eu/d/ABC123');
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const width = bytes.readUInt32BE(16);
  assert.ok(width >= 200, `ширина ${width}px`);
});
