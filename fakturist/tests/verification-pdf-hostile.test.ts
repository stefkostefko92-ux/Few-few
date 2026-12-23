import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';

const { scanVerificationFile } = await import('../src/verification/scan.js');

/**
 * Одитът от 22.12.2026, №1, 2 и 6: проверката на качения PDF беше квадратична (80 KB цифри спираха сървъра за
 * 7 s) и пускаше скрипт, който четците намират. Всеки доказан обход → отказ; обикновените файлове минават.
 */
const L = (text: string) => Buffer.from(text, 'latin1');
const JS = '<</S/JavaScript/JS(app.alert\\(1\\))>>';
const reason = async (file: Buffer) => {
  const result = await scanVerificationFile(file, 'application/pdf', null);
  return result.ok ? 'ok' : result.reason;
};

/** Каталог → действие 5, скрито в обектния поток 4; `sep` е между речника и данните. */
function hiddenScript(
  options: { dict?: string; sep?: string; body?: Buffer; extra?: string } = {},
): Buffer {
  const data = options.body ?? deflateSync(L(`5 0 ${JS}`));
  return Buffer.concat([
    L('%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R/OpenAction 5 0 R>>\nendobj\n'),
    L('2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n'),
    L('3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>\nendobj\n'),
    L(options.extra ?? ''),
    L(`4 0 obj\n<</Type/ObjStm/N 1/First 4${options.dict ?? '/Filter/FlateDecode'}`),
    L(`/Length ${data.length}>>${options.sep ?? '\nstream\n'}`),
    data,
    L('\nendstream\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF\n'),
  ]);
}
/** Нещо в данните на обикновен поток: четецът стига до него по отместването от xref таблицата. */
const inStreamData = (inner: string) =>
  L(
    `%PDF-1.4\n1 0 obj\n<</Type/Catalog/OpenAction 5 0 R>>\nendobj\n4 0 obj\n<</Length ${inner.length}>>\nstream\n${inner}\nendstream\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF\n`,
  );

const BYPASSES: Array<[string, Buffer]> = [
  ['`stream` само с CR', hiddenScript({ sep: '\nstream\r' })],
  ['`stream` с интервал', hiddenScript({ sep: '\nstream \n' })],
  ['`stream` с табулация', hiddenScript({ sep: '\nstream\t\n' })],
  ['коментар преди `stream`', hiddenScript({ sep: ' %x\nstream\n' })],
  [
    'филтър в масив през препратка',
    hiddenScript({ dict: '/Filter[6 0 R]', extra: '6 0 obj\n/FlateDecode\nendobj\n' }),
  ],
  ['масив от филтри без край', hiddenScript({ dict: `/Filter[${' '.repeat(5000)}/FlateDecode]` })],
  [
    '/DecodeParms през препратка',
    hiddenScript({
      dict: '/Filter/FlateDecode/DecodeParms 6 0 R',
      extra: '6 0 obj\n<</Predictor 12/Columns 8>>\nendobj\n',
    }),
  ],
  [
    '/Predictor през препратка',
    hiddenScript({ dict: '/Filter/FlateDecode/DecodeParms<</Predictor 1 0 R/Columns 8>>' }),
  ],
  [
    'коментар в речника на обектния поток',
    hiddenScript({ dict: '/Filter/FlateDecode/DecodeParms<</Predictor%x\n12/Columns 8>>' }),
  ],
  ['обект в данните на поток', inStreamData(`5 0 obj\n${JS}\nendobj\n`)],
  ['обект в данните, `0obj` слято', inStreamData(`5 0obj${JS}\nendobj\n`)],
  ['обект в данните, NUL за интервал', inStreamData(`5\0${'0\0'}obj${JS}\nendobj\n`)],
  ['обект в данните с коментари', inStreamData(`5%x\n0%y\nobj\n${JS}\nendobj\n`)],
  [
    'trailer с каталог в данните',
    inStreamData(`trailer\n<</Root<</Type/Catalog/OpenAction${JS}>>>>\n`),
  ],
  [
    'обектен поток, скрит в низ',
    L(
      `%PDF-1.7\n1 0 obj\n<</Title(4 0 obj <</First 4/Filter/ASCIIHexDecode/Length 2>>\nstream\n00\nendstream)>>\nendobj\n`,
    ),
  ],
];

for (const [name, file] of BYPASSES) {
  test(`скрит скрипт: ${name} — отказ`, async () => {
    assert.equal(await reason(file), 'unreadablePdf');
  });
}

test('скрит скрипт в четим обектен поток — „активно съдържание“', async () => {
  assert.equal(await reason(hiddenScript()), 'activeContent');
  assert.equal(await reason(hiddenScript({ dict: '/Filter/Fl#61teDecode' })), 'activeContent');
  assert.equal(
    await reason(hiddenScript({ sep: '\0stream\n' })),
    'activeContent',
    'NUL е празен знак',
  );
  assert.equal(
    await reason(hiddenScript({ dict: '/Filter/FlateDecode/DecodeParms null' })),
    'activeContent',
  );
});

const filler = (unit: string) => L('%PDF-1.4\n' + unit.repeat(Math.ceil(1_000_000 / unit.length)));
const HOSTILE: Array<[string, Buffer]> = [
  ['само цифри', filler('1')],
  ['цифри и интервали', filler('1 ')],
  ['номера без обект', filler('1 0 ob ')],
  ['`>>stream` без обект', filler('>>stream\n')],
  [
    'много потоци и много `stream` в данните',
    L(
      `%PDF-1.4\n${'1 0 obj<<>>stream\nendstream\n'.repeat(18_000)}1 0 obj<<>>stream\n${'>>stream\n'.repeat(55_000)}endstream\n`,
    ),
  ],
  ['`/FlateDecode stream` без край', filler('/FlateDecode stream\n')],
  [
    '`/FlateDecode stream` с един край',
    Buffer.concat([filler('/FlateDecode stream\n'), L('endstream')]),
  ],
  ['`/Filter[` без край', L(`%PDF-1.4\n1 0 obj<</First 1${'/Filter['.repeat(120_000)}>>stream\n`)],
  ['отворени речници', filler('1 0 obj<<')],
  ['`obj` и коментари в данните', inStreamData('1%'.repeat(100_000) + '\nobj '.repeat(160_000))],
  ['`%` и нов ред', filler('%\n')],
  ['/ByteRange', filler('/ByteRange[ ')],
  [
    'бомби за разархивиране',
    L(
      '%PDF-1.4\n' +
        `1 0 obj<</Filter/FlateDecode>>stream\n${deflateSync(Buffer.alloc(9 * 1024 * 1024, 65)).toString('latin1')}\nendstream\n`.repeat(
          100,
        ),
    ),
  ],
];

const SMALL = L('%PDF-1.4\n1 0 obj\n<</Type/Catalog>>\nendobj\n%%EOF\n');

test('файл без нито един обект (80 KB цифри) — нечетим', async () => {
  assert.equal(await reason(L('%PDF-1.4\n' + '1'.repeat(80_000))), 'unreadablePdf');
});

test('враждебен вход от 1 MB: до 2 s на файл, а сървърът отговаря през това време', async () => {
  await reason(SMALL); // първото пускане на работника не се мери
  let worst = 0;
  let last = performance.now();
  const beat = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last);
    last = now;
  }, 10);
  try {
    for (const [name, file] of HOSTILE) {
      const start = performance.now();
      const result = await scanVerificationFile(file, 'application/pdf', 'FKT-7K3M-Q9PX');
      const took = performance.now() - start;
      assert.ok(took < 2000, `${name}: ${Math.round(took)} ms`);
      assert.ok(result.ok || result.reason === 'unreadablePdf', name);
    }
  } finally {
    clearInterval(beat);
  }
  assert.ok(worst < 400, `главната нишка е стояла ${Math.round(worst)} ms`);
});

test('изтекло време и непускнал се работник — нечетим файл, не висяща заявка', async () => {
  const { runPdfScan } = await import('../src/verification/pdf-runner.js');
  const slow = await runPdfScan(filler('1 '), null, { timeoutMs: 1 });
  assert.deepEqual(slow, { ok: false, reason: 'unreadablePdf' });
  const missing = await runPdfScan(SMALL, null, {
    worker: new URL('./nyama-takav-rabotnik.js', import.meta.url),
  });
  assert.deepEqual(missing, { ok: false, reason: 'unreadablePdf' });
  // Опашката не е заседнала след тях.
  assert.equal(await reason(SMALL), 'ok');
});

test('обикновените файлове минават: дописан, подпис с голям /Contents, снимки, 10 MB', async () => {
  const base = hiddenScript({ body: deflateSync(L('5 0 <</A 1>>')) });
  assert.equal(await reason(base), 'ok');
  const update = L(
    '1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\ntrailer\n<</Prev 10>>\n%%EOF\n',
  );
  assert.equal(await reason(Buffer.concat([base, update])), 'ok', 'incremental update');
  const signed = (hex: number) =>
    L(
      `%PDF-1.7\n1 0 obj\n<</Type/Catalog>>\nendobj\n2 0 obj\n<</Type/Sig/ByteRange[0 10 20 30]/Contents<${'0'.repeat(hex)}>>>\nendobj\n%%EOF\n`,
    );
  for (const hex of [16_384, 65_536, 80_000, 524_288]) {
    assert.equal(await reason(signed(hex)), 'ok', `/Contents ${hex}`);
  }
  // Снимка с `/First` в низ не е обектен поток; „stream“ и „obj“ в заглавие са текст.
  const image =
    '1 0 obj\n<</Type/XObject/Name(a /First b)/Filter/DCTDecode/Length 3>>\nstream\nabc\nendstream\nendobj\n';
  const info = '2 0 obj\n<</Title(Data stream 5 objects, trailer)/Author(>stream)>>\nendobj\n';
  assert.equal(await reason(L(`%PDF-1.4\n${image}`)), 'ok');
  assert.equal(await reason(L(`%PDF-1.4\n${image}${info.replace('>stream', 'x stream')}`)), 'ok');
  const text = 'BT (ремарке trailer, 5 objects, stream) Tj ET\n';
  assert.equal(await reason(inStreamData(Buffer.from(text).toString('latin1'))), 'ok');
  const page = `1 0 obj<</Filter/DCTDecode>>stream\n${'x'.repeat(100_000)}\nendstream\nendobj\n`;
  assert.equal(await reason(L(`%PDF-1.4\n${page.repeat(100)}`)), 'ok', '10 MB');
});

test('паметта: малък файл, който се разгъва, не изяжда контейнера (512 MB за целия сървър)', async () => {
  const { runPdfScan } = await import('../src/verification/pdf-runner.js');
  const MB = 1024 * 1024;
  const fill = (unit: string, size: number) => unit.repeat(Math.floor(size / unit.length));
  const objects = (unit: string) => {
    const data = deflateSync(L(fill(unit, 8 * MB - 10)));
    const one = (n: number) =>
      Buffer.concat([
        L(
          `${n} 0 obj<</Type/ObjStm/N 1/First 4/Filter/FlateDecode/Length ${data.length}>>stream\n`,
        ),
        data,
        L('\nendstream endobj\n'),
      ]);
    return Buffer.concat([L('%PDF-1.7\n'), one(1), one(2), one(3)]);
  };
  const files: Array<[string, Buffer]> = [
    ['имена в обектни потоци', objects('/A ')],
    ['кодирани имена в обектни потоци', objects('/#41 ')],
    ['низове в един речник', L(`%PDF-1.4\n1 0 obj<<${fill('()', 9 * MB)}>>endobj\n`)],
    ['имена в един речник', L(`%PDF-1.4\n1 0 obj<<${fill('/#41', 9 * MB)}>>endobj\n`)],
    ['дребни обекти', L(`%PDF-1.4\n${fill('1 0 obj<<>>', 9 * MB)}`)],
  ];
  await runPdfScan(SMALL, null);
  for (const [name, file] of files) {
    const base = process.memoryUsage.rss();
    let peak = base;
    const watch = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 5);
    await runPdfScan(file, 'FKT-7K3M-Q9PX');
    clearInterval(watch);
    const grown = Math.round((peak - base) / MB);
    assert.ok(grown < 200, `${name}: +${grown} MB`);
  }
});

test('вграден файл и мултимедия — отказ и без незадължителното /Type/EmbeddedFile', async () => {
  const withObjects = (page: string, rest: string) =>
    L(
      `%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R${page}>>\nendobj\n${rest}trailer\n<</Root 1 0 R>>\n%%EOF\n`,
    );
  const attached =
    '5 0 obj\n<</F(invoice.exe)/EF<</F 6 0 R>>>>\nendobj\n6 0 obj\n<</Length 9>>\nstream\nMZ-canary\nendstream\nendobj\n';
  const annotation = (dictionary: string) => `4 0 obj\n<<${dictionary}>>\nendobj\n`;
  const cases: Array<[string, Buffer]> = [
    ['/FS с /EF', withObjects('/Annots[4 0 R]', `${annotation('/Subtype/X/FS 5 0 R')}${attached}`)],
    ['/AF с /EF', withObjects('/AF[5 0 R]', attached)],
    ['/E#46', withObjects('/AF[5 0 R]', attached.replace('/EF', '/E#46'))],
    ['прикачен файл', withObjects('/Annots[4 0 R]', annotation('/Subtype/FileAttachment/FS(a)'))],
    ['филм', withObjects('/Annots[4 0 R]', annotation('/Subtype/Movie/A true'))],
    ['звук', withObjects('/Annots[4 0 R]', annotation('/Subtype/Sound'))],
    ['медия', withObjects('/AA<</O<</S/Rendition/OP 0>>>>', '')],
    ['3D', withObjects('/Annots[4 0 R]', annotation('/Subtype/3D'))],
  ];
  for (const [name, file] of cases) assert.equal(await reason(file), 'activeContent', name);
  // Обикновена връзка и шрифт с подобно име остават.
  const link = annotation('/Subtype/Link/A<</S/URI/URI(https://example.test/)>>');
  assert.equal(
    await reason(withObjects('/Annots[4 0 R]/Resources<</Font<</EF1 7 0 R>>>>', link)),
    'ok',
  );
});
