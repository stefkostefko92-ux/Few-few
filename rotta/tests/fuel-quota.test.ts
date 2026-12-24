import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertXsd } from './xsd.js';
import { tripFuelClass, vehicleFuelClass } from '../src/domain/fuel-class.js';
import {
  contractAt,
  FUEL_QUOTA_FROM,
  fuelNote,
  fuelOf,
  quarterOf,
  quotaOf,
} from '../src/invoicing/fuel-quota.js';
import {
  buildFatturaPA,
  summarize,
  type Cedente,
  type Cessionario,
  type InvoiceDoc,
} from '../src/invoicing/fatturapa.js';
import { regimeLine } from '../src/invoicing/vat.js';

/** Делът на горивото във фактурата (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008). */

test('90: класът по класовете на MIT („fino a 3,5 t“, „oltre 3,5 e fino a 12“…) — границите в kg', () => {
  assert.equal(vehicleFuelClass(null), null);
  assert.equal(vehicleFuelClass(3_500), 'A');
  assert.equal(vehicleFuelClass(3_501), 'B');
  assert.equal(vehicleFuelClass(12_000), 'B');
  assert.equal(vehicleFuelClass(12_001), 'C');
  assert.equal(vehicleFuelClass(26_000), 'C');
  assert.equal(vehicleFuelClass(26_001), 'D');
  assert.equal(vehicleFuelClass(44_000), 'D');
});

test('90: класът на курса — само камион с маса и без ремарке', () => {
  assert.equal(tripFuelClass({ vehicleMassKg: 40_000, hasTrailer: false }), 'D');
  assert.equal(tripFuelClass({ vehicleMassKg: 18_000, hasTrailer: true }), null);
  assert.equal(tripFuelClass({ vehicleMassKg: null, hasTrailer: false }), null);
});

test('90: тримесечието по датата', () => {
  assert.deepEqual(quarterOf('2026-01-01'), { year: 2026, quarter: 1 });
  assert.deepEqual(quarterOf('2026-03-31'), { year: 2026, quarter: 1 });
  assert.deepEqual(quarterOf('2026-04-01'), { year: 2026, quarter: 2 });
  assert.deepEqual(quarterOf('2026-10-24'), { year: 2026, quarter: 4 });
  assert.deepEqual(quarterOf('2027-01-01'), { year: 2027, quarter: 1 });
});

test('90: делът — основата × минимума, половината нагоре до цял цент', () => {
  assert.equal(quotaOf(100_000, 2_050), 20_500);
  assert.equal(quotaOf(123_456, 2_050), 25_308);
  assert.equal(quotaOf(333, 1_500), 50);
  assert.equal(quotaOf(331, 1_500), 50);
  assert.equal(quotaOf(329, 1_500), 49);
  assert.equal(quotaOf(0, 2_050), 0);
});

test('90: договорът за курса — последният с validFrom не след датата', () => {
  const list = [
    { validFrom: '2026-01-01', written: false },
    { validFrom: '2026-11-15', written: true },
  ];
  assert.equal(contractAt(list, '2025-12-31'), null);
  assert.equal(contractAt(list, '2026-11-14')?.written, false);
  assert.equal(contractAt(list, '2026-11-15')?.written, true);
  assert.equal(contractAt([...list].reverse(), '2026-12-01')?.written, true);
});

const nonWritten = [{ validFrom: '2026-01-01', written: false }];
const mitD = [{ year: 2026, quarter: 4, fuelClass: 'D' as const, minBp: 2_050 }];

test('90: статусът на реда — кога не е нужен', () => {
  assert.equal(FUEL_QUOTA_FROM, '2026-10-24');
  // Ред без курс.
  assert.equal(
    fuelOf({ tripDate: null, baseCents: 100_000, fuelClass: 'D' }, nonWritten, mitD).status,
    'NOT_REQUIRED',
  );
  // Курс преди 24.10.2026.
  assert.equal(
    fuelOf({ tripDate: '2026-10-23', baseCents: 100_000, fuelClass: 'D' }, nonWritten, mitD).status,
    'NOT_REQUIRED',
  );
  // Писмен договор.
  assert.equal(
    fuelOf(
      { tripDate: '2026-11-10', baseCents: 100_000, fuelClass: 'D' },
      [{ validFrom: '2026-01-01', written: true }],
      mitD,
    ).status,
    'NOT_REQUIRED',
  );
});

test('90: статусът на реда — какво чака и кога е сметнат', () => {
  assert.equal(
    fuelOf({ tripDate: '2026-11-10', baseCents: 100_000, fuelClass: 'D' }, [], mitD).status,
    'CONTRACT_UNKNOWN',
  );
  assert.equal(
    fuelOf({ tripDate: '2026-11-10', baseCents: 100_000, fuelClass: null }, nonWritten, mitD)
      .status,
    'CLASS_UNKNOWN',
  );
  assert.equal(
    fuelOf({ tripDate: '2026-11-10', baseCents: 100_000, fuelClass: 'C' }, nonWritten, mitD).status,
    'MIT_MISSING',
  );
  assert.equal(
    fuelOf({ tripDate: '2027-01-05', baseCents: 100_000, fuelClass: 'D' }, nonWritten, mitD).status,
    'MIT_MISSING',
  );
  assert.deepEqual(
    fuelOf({ tripDate: '2026-10-24', baseCents: 100_000, fuelClass: 'D' }, nonWritten, mitD),
    { status: 'OK', fuelClass: 'D', bp: 2_050, period: '2026-Q4', quotaCents: 20_500 },
  );
  // Чакащият статус пак носи класа и тримесечието, които са известни.
  assert.deepEqual(
    fuelOf({ tripDate: '2026-11-10', baseCents: 100_000, fuelClass: 'C' }, nonWritten, mitD),
    { status: 'MIT_MISSING', fuelClass: 'C', bp: null, period: '2026-Q4', quotaCents: null },
  );
});

test('90: бележката в описанието — сумата и процентът с десетична запетая', () => {
  assert.equal(
    fuelNote({ quotaCents: 20_500, bp: 2_050, fuelClass: 'D', period: '2026-Q4' }),
    ' - di cui quota carburante EUR 205,00 (art. 83-bis c. 5-bis DL 112/2008, valore minimo MIT 20,50% classe D, T4/2026)',
  );
  assert.equal(
    fuelNote({ quotaCents: 123_405, bp: 700, fuelClass: 'A', period: '2027-Q1' }),
    ' - di cui quota carburante EUR 1234,05 (art. 83-bis c. 5-bis DL 112/2008, valore minimo MIT 7,00% classe A, T1/2027)',
  );
});

// ── FatturaPA ──

const cedente: Cedente = {
  name: 'Trasporti Alfa S.r.l.',
  vatNumber: 'IT01234567890',
  taxCode: '01234567890',
  address: 'Via Emilia 10',
  postalCode: '40100',
  city: 'Bologna',
  province: 'BO',
  country: 'IT',
  regimeFiscale: 'RF01',
  rea: null,
  iban: null,
};
const cessionario: Cessionario = {
  name: 'Ceramiche Sassuolo S.p.A.',
  vatNumber: '09876543210',
  taxCode: null,
  address: 'Via Radici in Piano 5',
  postalCode: '41049',
  city: 'Sassuolo',
  province: 'MO',
  country: 'IT',
  sdiCode: 'M5UXCR1',
  pec: null,
};
const iva = regimeLine('IVA22', '2026-12-04');
const fuel = { quotaCents: 20_500, bp: 2_050, fuelClass: 'D' as const, period: '2026-Q4' };
const doc = (description: string, withFuel: boolean): InvoiceDoc => ({
  number: '1/2026',
  date: '2026-12-04',
  dueDate: null,
  progressivo: '00001',
  bollo: false,
  causale: null,
  paymentMethod: null,
  lines: [
    {
      description,
      quantity: 1,
      unitPriceCents: 100_000,
      ...iva,
      fuel: withFuel ? fuel : null,
    },
  ],
});

test('90: XML — бележката в Descrizione и AltriDatiGestionali; сумите не се променят', () => {
  const plain = buildFatturaPA(
    doc('Trasporto del 10/11/2026: Sassuolo -> Modena', false),
    cedente,
    cessionario,
  );
  const xml = buildFatturaPA(
    doc('Trasporto del 10/11/2026: Sassuolo -> Modena', true),
    cedente,
    cessionario,
  );
  assertXsd(xml);
  assert.ok(!plain.includes('AltriDatiGestionali'));
  assert.match(
    xml,
    /<Descrizione>Trasporto del 10\/11\/2026: Sassuolo -&gt; Modena - di cui quota carburante EUR 205,00 \(art\. 83-bis c\. 5-bis DL 112\/2008, valore minimo MIT 20,50% classe D, T4\/2026\)<\/Descrizione>/,
  );
  assert.match(
    xml,
    /<AliquotaIVA>22\.00<\/AliquotaIVA><AltriDatiGestionali><TipoDato>CARBURANTE<\/TipoDato><RiferimentoTesto>ART\.83-BIS C\.5-BIS DL 112\/2008<\/RiferimentoTesto><RiferimentoNumero>205\.00<\/RiferimentoNumero><\/AltriDatiGestionali><\/DettaglioLinee>/,
  );
  for (const tag of ['PrezzoTotale', 'ImponibileImporto', 'Imposta', 'ImportoTotaleDocumento']) {
    const re = new RegExp(`<${tag}>([^<]+)</${tag}>`);
    assert.equal(re.exec(xml)?.[1], re.exec(plain)?.[1], tag);
  }
  assert.equal(summarize(doc('x', true).lines).totalCents, 122_000);
});

test('90: XML — при дълго описание се реже текстът, бележката остава цяла (до 1000 знака)', () => {
  const xml = buildFatturaPA(doc('A'.repeat(1_000), true), cedente, cessionario);
  assertXsd(xml);
  const d = /<Descrizione>([^<]+)<\/Descrizione>/.exec(xml)?.[1] ?? '';
  assert.equal(d.length, 1_000);
  assert.ok(d.endsWith('classe D, T4/2026)'));
});
