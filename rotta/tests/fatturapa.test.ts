import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  amount,
  buildFatturaPA,
  fileName,
  invoiceProblems,
  latin,
  progressivo,
  splitVat,
  summarize,
  type Cedente,
  type Cessionario,
  type InvoiceDoc,
} from '../src/invoicing/fatturapa.js';
import { defaultRegime, regimeLine } from '../src/invoicing/vat.js';

/** Електронната фактура FatturaPA (SPEC инв. 71): XML по XSD v1.2.2, суми в цели центове. */

const XSD = join(
  import.meta.dirname,
  'fixtures/fatturapa/Schema_del_file_xml_FatturaPA_v1.2.2.xsd',
);
let xmllint = true;
try {
  execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
} catch {
  xmllint = false;
}

function assertValid(xml: string): void {
  if (!xmllint) return;
  const dir = mkdtempSync(join(tmpdir(), 'fpa-'));
  const file = join(dir, 'f.xml');
  writeFileSync(file, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', XSD, file], { stdio: 'pipe' });
  } catch (e) {
    const err = e as { stderr?: Buffer };
    assert.fail(`XSD: ${err.stderr?.toString() ?? String(e)}`);
  }
}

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
  rea: { office: 'BO', number: '123456' },
  iban: 'IT60X0542811101000000123456',
};
const italian: Cessionario = {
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
const french: Cessionario = {
  name: 'Entrepôt Lyon Sud SARL',
  vatNumber: 'FR12345678901',
  taxCode: null,
  address: 'Rue de la République 1',
  postalCode: '69001',
  city: 'Lyon',
  province: null,
  country: 'FR',
  sdiCode: null,
  pec: null,
};
const doc = (over: Partial<InvoiceDoc> = {}): InvoiceDoc => ({
  number: '7/2026',
  date: '2026-12-02',
  dueDate: '2027-01-31',
  progressivo: '0000A',
  bollo: false,
  causale: null,
  paymentMethod: 'MP05',
  lines: [
    {
      description: 'Trasporto del 02/12/2026 — Sassuolo → Modena (rif. BO-77)',
      quantity: 1,
      unitPriceCents: 45_000,
      vatRate: 2200,
      natura: null,
      legalRef: null,
    },
    {
      description: 'Sosta in attesa di scarico',
      quantity: 2,
      unitPriceCents: 2_525,
      vatRate: 2200,
      natura: null,
      legalRef: null,
    },
  ],
  ...over,
});

test('71: сумите са цели центове → „12.34“; без float', () => {
  assert.equal(amount(0), '0.00');
  assert.equal(amount(5), '0.05');
  assert.equal(amount(123_456), '1234.56');
  assert.equal(amount(-250), '-2.50');
});

test('71: ДДС по ставка — закръгляне половината нагоре в центове, общо = основа + данък', () => {
  const s = summarize(doc().lines);
  assert.deepEqual(s.groups, [
    { vatRate: 2200, natura: null, legalRef: null, taxableCents: 50_050, vatCents: 11_011 },
  ]);
  assert.equal(s.totalCents, 61_061);
  // 0,05 € × 22 % = 0,011 → 0,01; 0,25 € × 22 % = 0,055 → 0,06 (половината нагоре)
  assert.equal(
    summarize([
      {
        quantity: 1,
        unitPriceCents: 25,
        vatRate: 2200,
        natura: null,
        legalRef: null,
        description: 'x',
      },
    ]).groups[0]?.vatCents,
    6,
  );
  const mixed = summarize([
    ...doc().lines,
    {
      description: 'Trasporto verso la Svizzera',
      quantity: 1,
      unitPriceCents: 80_000,
      vatRate: 0,
      natura: 'N3.4',
      legalRef: 'Non imponibile art. 9, c. 1, n. 2, DPR 633/72',
    },
  ]);
  assert.equal(mixed.groups.length, 2);
  assert.equal(mixed.totalCents, 61_061 + 80_000);
  assert.equal(mixed.noVatCents, 80_000);
});

test('71: латиница-1 за SdI — типографските знаци стават ASCII, останалото се маха; таван на дължината', () => {
  assert.equal(latin('Trasporto — “BO” → MO… 5 €', 100), 'Trasporto - "BO" -> MO... 5 EUR');
  assert.equal(latin('Città perché', 100), 'Città perché');
  assert.equal(latin('Склад София', 100), 'Sklad Sofiya');
  assert.equal(latin('a'.repeat(70), 60), 'a'.repeat(60));
});

test('71: ДДС номер → държава и код; номер на изпращането в база 36', () => {
  assert.deepEqual(splitVat('IT01234567890', 'IT'), { country: 'IT', code: '01234567890' });
  assert.deepEqual(splitVat('01234567890', 'IT'), { country: 'IT', code: '01234567890' });
  assert.deepEqual(splitVat('FR 12 345678901', 'FR'), { country: 'FR', code: '12345678901' });
  assert.deepEqual(splitVat('EL123456789', 'GR'), { country: 'EL', code: '123456789' });
  assert.equal(progressivo(1), '00001');
  assert.equal(progressivo(36), '00010');
  assert.equal(progressivo(36 ** 5 - 1), 'ZZZZZ');
  assert.throws(() => progressivo(36 ** 5));
  assert.equal(fileName(cedente, '0000A'), 'IT01234567890_0000A.xml');
});

test('71: XML за италиански възложител — валиден по XSD, с код на получателя и плащане', () => {
  const xml = buildFatturaPA(doc(), cedente, italian);
  assertValid(xml);
  assert.match(xml, /<FormatoTrasmissione>FPR12<\/FormatoTrasmissione>/);
  assert.match(xml, /<CodiceDestinatario>M5UXCR1<\/CodiceDestinatario>/);
  assert.match(xml, /<IdTrasmittente><IdPaese>IT<\/IdPaese><IdCodice>01234567890<\/IdCodice>/);
  assert.match(xml, /<ImportoTotaleDocumento>610.61<\/ImportoTotaleDocumento>/);
  assert.match(xml, /<PrezzoTotale>50.50<\/PrezzoTotale>/);
  assert.match(xml, /<Imposta>110.11<\/Imposta>/);
  assert.match(xml, /<IBAN>IT60X0542811101000000123456<\/IBAN>/);
  assert.match(xml, /<IscrizioneREA><Ufficio>BO<\/Ufficio><NumeroREA>123456<\/NumeroREA>/);
  assert.match(xml, /Trasporto del 02\/12\/2026 - Sassuolo -&gt; Modena/);
});

test('71: XML за чуждестранен възложител — XXXXXXX, CAP 00000, N2.1 с основание; бандеролът', () => {
  const xml = buildFatturaPA(
    doc({
      bollo: true,
      lines: [
        {
          description: 'Trasporto Sassuolo → Lyon',
          quantity: 1,
          unitPriceCents: 120_000,
          vatRate: 0,
          natura: 'N2.1',
          legalRef: 'Inversione contabile - art. 7-ter DPR 633/72',
        },
      ],
    }),
    cedente,
    french,
  );
  assertValid(xml);
  assert.match(xml, /<CodiceDestinatario>XXXXXXX<\/CodiceDestinatario>/);
  assert.match(xml, /<CAP>00000<\/CAP>/);
  const buyer = /<CessionarioCommittente>[^]*?<\/CessionarioCommittente>/.exec(xml)?.[0] ?? '';
  assert.doesNotMatch(buyer, /<Provincia>/, 'провинция само за Италия');
  assert.match(xml, /<IdFiscaleIVA><IdPaese>FR<\/IdPaese><IdCodice>12345678901<\/IdCodice>/);
  assert.match(xml, /<AliquotaIVA>0.00<\/AliquotaIVA><Natura>N2.1<\/Natura>/);
  assert.match(
    xml,
    /<RiferimentoNormativo>Inversione contabile - art. 7-ter DPR 633\/72<\/RiferimentoNormativo>/,
  );
  assert.match(
    xml,
    /<DatiBollo><BolloVirtuale>SI<\/BolloVirtuale><ImportoBollo>2.00<\/ImportoBollo><\/DatiBollo>/,
  );
});

test('71: PEC вместо код → 0000000 + PECDestinatario; липсващите данни се изреждат', () => {
  const xml = buildFatturaPA(doc(), cedente, {
    ...italian,
    sdiCode: null,
    pec: 'amministrazione@pec.example.it',
  });
  assertValid(xml);
  assert.match(xml, /<CodiceDestinatario>0000000<\/CodiceDestinatario>/);
  assert.match(xml, /<PECDestinatario>amministrazione@pec.example.it<\/PECDestinatario>/);

  assert.deepEqual(invoiceProblems(cedente, italian), []);
  assert.deepEqual(
    invoiceProblems(
      { ...cedente, vatNumber: null, address: null, postalCode: '401', city: null },
      { ...italian, vatNumber: null, taxCode: null, postalCode: null, city: null, address: null },
    ),
    [
      'cedente.vatNumber',
      'cedente.address',
      'cedente.postalCode',
      'cedente.city',
      'cessionario.vatOrTaxCode',
      'cessionario.address',
      'cessionario.postalCode',
      'cessionario.city',
    ],
  );
  assert.deepEqual(
    invoiceProblems(cedente, { ...french, postalCode: null }),
    [],
    'чужбина — CAP 00000',
  );
});

test('71: основанието следва датата — DPR 633/72 до 31.12.2026, TU IVA (D.Lgs. 10/2026) от 01.01.2027', () => {
  assert.equal(
    regimeLine('N2_1_UE', '2026-12-31').legalRef,
    'Inversione contabile - art. 7-ter DPR 633/72',
  );
  assert.equal(
    regimeLine('N2_1_UE', '2027-01-01').legalRef,
    'Inversione contabile - art. 17 D.Lgs. 10/2026',
  );
  assert.equal(
    regimeLine('N3_4', '2027-02-01').legalRef,
    'Non imponibile - art. 49, c. 1, lett. b), D.Lgs. 10/2026',
  );
  assert.deepEqual(regimeLine('IVA22', '2027-02-01'), {
    regime: 'IVA22',
    vatRate: 2200,
    natura: null,
    legalRef: null,
  });
  assert.equal(defaultRegime('IT'), 'IVA22');
  assert.equal(defaultRegime('DE'), 'N2_1_UE');
  assert.equal(
    defaultRegime('CH'),
    'N2_1_EXTRA',
    'N3.4 не се предлага сам — зависи от възложителя',
  );
});

test('71: split payment (чл. 17-ter) → EsigibilitaIVA „S“, плаща се само основата', () => {
  const xml = buildFatturaPA(doc({ splitPayment: true }), cedente, italian);
  assertValid(xml);
  assert.match(xml, /<EsigibilitaIVA>S<\/EsigibilitaIVA>/);
  assert.match(xml, /<ImportoPagamento>500.50<\/ImportoPagamento>/);
  assert.match(xml, /<ImportoTotaleDocumento>610.61<\/ImportoTotaleDocumento>/);
});
