import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderPdf } from '../src/documents/pdf.js';
import { DEFAULT_PDF_STYLE, resolvePdfStyle } from '../src/documents/pdf-style.js';
import { calculate } from '../src/einvoice/calculate.js';
import { InvoiceInputSchema } from '../src/einvoice/model.js';
import { domestic } from './fixtures/einvoice-samples.js';

const FONT_ROOT = process.env['PDF_FONT_ROOT'] ?? '/usr/share/fonts/truetype';

/** Думите с мястото им на страницата (pdftotext -bbox) — PDF-ът се проверява както се вижда. */
async function words(overrides: object): Promise<Array<{ text: string; y: number }>> {
  const input = InvoiceInputSchema.parse({ ...domestic, ...overrides });
  const pdf = await renderPdf(
    input,
    calculate(input),
    { number: '0000000001' } as Parameters<typeof renderPdf>[2],
    resolvePdfStyle(DEFAULT_PDF_STYLE, null, FONT_ROOT),
  );
  const dir = mkdtempSync(join(tmpdir(), 'pdf-lines-'));
  writeFileSync(join(dir, 'a.pdf'), pdf);
  const html = execFileSync('pdftotext', ['-bbox', join(dir, 'a.pdf'), '-'], { encoding: 'utf8' });
  return [...html.matchAll(/yMin="([\d.]+)"[^>]*>([^<]*)<\/word>/g)].map((m) => ({
    y: Number(m[1]),
    text: m[2]!,
  }));
}

const line = (id: string, name: string, quantity: string, netPrice: string) => ({
  id,
  name,
  quantity,
  unitCode: 'C62',
  netPrice,
  vat: { category: 'S', rate: '20' },
});

test('големите числа остават на своя ред и не се качват върху следващия', async () => {
  const found = await words({
    allowanceCharges: [],
    lines: [
      line('1', 'Първи', '12345.678', '1234567.89'),
      line('2', 'Втори', '1', '100'),
      line('3', 'Трети', '1', '100'),
    ],
  });
  const at = (text: string) => found.find((w) => w.text === text)?.y ?? NaN;
  const [first, second] = [at('Първи'), at('Втори')];
  assert.ok(second > first);
  // Всички части на първия ред (количество, цена, стойност) са над началото на втория.
  const quantity = found.filter((w) => w.text.includes('12345,678'));
  assert.equal(quantity.length, 1, 'количеството не се пренася');
  assert.ok(quantity[0]!.y < second - 4);
  const between = found.filter((w) => w.y > second - 3 && w.y < at('Трети') - 3);
  const texts = between.map((w) => w.text).join(' ');
  assert.match(texts, /Втори/);
  assert.doesNotMatch(texts, /567|890|678/, `върху втория ред: ${texts}`);
});

test('закръглянето към „За плащане“ има свой ред', async () => {
  const found = await words({ roundingAmount: '0.05' });
  assert.ok(found.some((w) => w.text === 'Закръгляне'));
  const plain = await words({});
  assert.ok(!plain.some((w) => w.text === 'Закръгляне'));
});
