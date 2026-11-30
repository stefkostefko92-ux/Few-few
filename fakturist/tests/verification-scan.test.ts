import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';

const { scanVerificationFile } = await import('../src/verification/scan.js');

/**
 * SPEC 103 (Кодаджията, 28.11.2026: проверката пускаше файла, когато не можеше да разархивира поток):
 * обектният поток (`/First`) — там четецът намира речници — или се прочита изцяло, или файлът е „нечетим“.
 * Снимките и съдържанието на страниците не носят речници и не се разархивират; активното съдържание не се
 * търси в данните им (в компресирана снимка `/JS` се среща случайно).
 */
const OBJSTM = '/Type /ObjStm /N 1 /First 4';
const object = (n: number, dict: string, data: Buffer) =>
  Buffer.concat([
    Buffer.from(`${n} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`, 'latin1'),
    data,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
  ]);
const pdf = (...objects: Buffer[]) =>
  Buffer.concat([
    Buffer.from('%PDF-1.7\n', 'latin1'),
    ...objects,
    Buffer.from('trailer\n<< /Root 2 0 R >>\n%%EOF\n', 'latin1'),
  ]);
const hidden = Buffer.from('<< /S /JavaScript /JS (app.alert(1)) >>', 'latin1');
const reason = async (file: Buffer) => {
  const result = await scanVerificationFile(file, 'application/pdf', null);
  return result.ok ? 'ok' : result.reason;
};

test('скрипт в компресиран обектен поток — отказ', async () => {
  assert.equal(
    await reason(pdf(object(1, `${OBJSTM} /Filter /FlateDecode`, deflateSync(hidden)))),
    'activeContent',
  );
  assert.equal(await reason(pdf(object(1, OBJSTM, hidden))), 'activeContent');
});

test('обектен поток с филтър, който не четем (ASCIIHex, ASCII85, LZW, верига, препратка) — нечетим', async () => {
  const hex = Buffer.from(`${hidden.toString('hex')}>`, 'latin1');
  const chain = Buffer.from(`${deflateSync(hidden).toString('hex')}>`, 'latin1');
  const cases: Array<[string, Buffer]> = [
    ['/Filter /ASCIIHexDecode', hex],
    ['/Filter /ASCII85Decode', Buffer.from('87cURD]i,"Ebo80~>', 'latin1')],
    ['/Filter /LZWDecode', randomBytes(64)],
    ['/Filter [/ASCIIHexDecode /FlateDecode]', chain],
    ['/Filter 5 0 R', deflateSync(hidden)],
    ['/Filter /FlateDecode /Filter /ASCIIHexDecode', hex],
    ['/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 5 >>', deflateSync(hidden)],
  ];
  for (const [dict, data] of cases) {
    assert.equal(await reason(pdf(object(1, `${OBJSTM} ${dict}`, data))), 'unreadablePdf', dict);
  }
});

test('обектен поток над тавана на разархивирането или повреден — нечетим', async () => {
  const big = deflateSync(Buffer.concat([Buffer.alloc(9 * 1024 * 1024, 0x20), hidden]));
  assert.equal(
    await reason(pdf(object(1, `${OBJSTM} /Filter /FlateDecode`, big))),
    'unreadablePdf',
  );
  assert.equal(
    await reason(pdf(object(1, `${OBJSTM} /Filter /FlateDecode`, randomBytes(256)))),
    'unreadablePdf',
  );
});

test('обектен поток под прикритие на „снимка“ (с /First) — не се пропуска', async () => {
  const dict = '/Subtype /Image /N 1 /First 4 /Filter /DCTDecode';
  assert.equal(await reason(pdf(object(1, dict, randomBytes(64)))), 'unreadablePdf');
});

test('речник, който не разчитаме (низ с „>>“, коментар), не скрива /First', async () => {
  const tricky = `/Title (a >> stream) ${OBJSTM} /Filter /ASCIIHexDecode`;
  const hex = Buffer.from(`${hidden.toString('hex')}>`, 'latin1');
  assert.equal(await reason(pdf(object(1, tricky, hex))), 'unreadablePdf');
  // Коментар между `obj` и речника — обектът не се разпознава, ключовата дума `stream` остава без собственик.
  const orphan = Buffer.concat([
    Buffer.from(
      `1 0 obj % x\n<< ${OBJSTM} /Filter /ASCIIHexDecode /Length ${hex.length} >>\nstream\n`,
    ),
    hex,
    Buffer.from('\nendstream\nendobj\n'),
  ]);
  assert.equal(await reason(pdf(orphan)), 'unreadablePdf');
});

test('защитен с парола PDF — нечетим', async () => {
  const file = Buffer.concat([
    pdf(object(1, '/Filter /FlateDecode', deflateSync(Buffer.from('BT ET')))),
    Buffer.from('trailer\n<< /Encrypt 9 0 R /Root 2 0 R >>\n', 'latin1'),
  ]);
  assert.equal(await reason(file), 'unreadablePdf');
});

test('сканиран документ: снимки в JPEG, голяма компресирана снимка, „/JS“ в данните — приема се', async () => {
  const jpegData = Buffer.concat([
    randomBytes(2048),
    Buffer.from('/JS /Launch '),
    randomBytes(2048),
  ]);
  const raster = deflateSync(Buffer.alloc(12 * 1024 * 1024, 0xff));
  const file = pdf(
    object(1, '/Type /XObject /Subtype /Image /Width 10 /Height 10 /Filter /DCTDecode', jpegData),
    object(
      2,
      '/Type /XObject /Subtype /Image /Width 2000 /Height 2000 /Filter /FlateDecode',
      raster,
    ),
    object(3, '/Filter /LZWDecode', randomBytes(128)),
    object(4, '/Filter /FlateDecode', randomBytes(128)),
  );
  assert.equal(await reason(file), 'ok');
});

test('обикновените PDF-и минават: страница с компресирано съдържание и подписаните образци', async () => {
  const page = pdf(object(1, '/Filter /FlateDecode', deflateSync(Buffer.from('BT (Test) Tj ET'))));
  assert.equal(await reason(page), 'ok');
  // Записан от Adobe/при подписване с КЕП: обектен поток (FlateDecode) + xref поток с предиктор.
  const saved = pdf(
    object(
      1,
      `${OBJSTM} /Filter /FlateDecode`,
      deflateSync(Buffer.from('3 0 << /Type /Catalog >>')),
    ),
    object(
      2,
      '/Type /XRef /W [1 2 1] /Size 4 /Filter /FlateDecode /DecodeParms << /Columns 4 /Predictor 12 >>',
      deflateSync(randomBytes(20)),
    ),
  );
  assert.equal(await reason(saved), 'ok');
  for (const name of ['unsigned', 'signed-rsa', 'signed-ec']) {
    const file = readFileSync(new URL(`./fixtures/verification/${name}.pdf`, import.meta.url));
    assert.equal(await reason(file), 'ok', name);
  }
});

test('кодът на проверката — в речник и в компресиран поток', async () => {
  const info = pdf(Buffer.from('3 0 obj\n<< /Keywords (FKT-7K3M-Q9PX) >>\nendobj\n'));
  const stream = pdf(
    object(1, '/Filter /FlateDecode', deflateSync(Buffer.from('(FKT-7K3M-Q9PX) Tj'))),
  );
  for (const file of [info, stream]) {
    const result = await scanVerificationFile(file, 'application/pdf', 'FKT-7K3M-Q9PX');
    assert.ok(result.ok && result.codeFound === true);
  }
});
