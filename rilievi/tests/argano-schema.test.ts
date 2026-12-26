// The drawing of the wrap angle (owner, 20 December 2026 — "I want it the same way you see it in the Excel
// file, so people can understand which measure what is actually"): our own schematic with the same pieces as
// the owner's sheet — the traction pulley on top, the deflection pulley lower and to the side, the rope that
// wraps them, A, B, the rope drop, D1/D2, r1/r2 and α. One set of shapes for the form (canvas) and the PDF.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import PDFDocument from 'pdfkit';
import { limiteDi } from '../src/argano/dati.js';
import { inBuffer } from '../src/argano/pdf-testata.js';
import {
  altezzaSchemaPdf,
  disegnaSchemaAvvolgimento,
  LARGHEZZA_SCHEMA_PDF,
} from '../src/argano/pdf-schema.js';
import {
  CAMPI_SCHEMA,
  schemaAvvolgimento,
  type ElementoSchema,
  type Punto,
} from '../src/argano/schema-avvolgimento.js';
import { translatorFor } from '../src/i18n.js';
import { fontDir, fontsHere } from './scheda-pdf.js';

const t = translatorFor('it');
const schema = schemaAvvolgimento(t);
const EPS = 0.02; // the coordinates are rounded to two decimals

const dist = (p: Punto, q: Punto) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const of = <K extends ElementoSchema['tipo']>(tipo: K) =>
  schema.elementi.filter((e): e is Extract<ElementoSchema, { tipo: K }> => e.tipo === tipo);
const cerchio = (chiave: string) => {
  const c = of('cerchio').find((e) => e.chiave === chiave);
  assert.ok(c, chiave);
  return c;
};
const linea = (chiave: string) => {
  const l = of('linea').find((e) => e.chiave === chiave);
  assert.ok(l, chiave);
  return l;
};
const fine = (a: { c: Punto; r: number }, angolo: number): Punto => [
  a.c[0] + a.r * Math.cos(angolo),
  a.c[1] + a.r * Math.sin(angolo),
];

describe('the schematic of the wrap angle', () => {
  const trazione = cerchio('d1');
  const rinvio = cerchio('d2');

  it('puts the traction pulley on top and the deflection pulley lower and to the side', () => {
    assert.ok(trazione.r > rinvio.r);
    assert.ok(rinvio.c[1] - trazione.c[1] > trazione.r + rinvio.r, 'one under the other');
    assert.ok(rinvio.c[0] > trazione.c[0], 'the deflection pulley is to the side');
  });

  it('draws one rope: down from the traction pulley, over it, to the deflection pulley and down again', () => {
    const fune = schema.elementi.filter(
      (e): e is Extract<ElementoSchema, { tipo: 'linea' | 'arco' }> =>
        (e.tipo === 'linea' || e.tipo === 'arco') && e.ruolo === 'fune',
    );
    assert.deepEqual(
      fune.map((e) => e.tipo),
      ['linea', 'arco', 'linea', 'arco', 'linea'],
    );
    const capi = fune.map((e): [Punto, Punto] =>
      e.tipo === 'linea' ? [e.da, e.a] : [fine(e, e.da), fine(e, e.a)],
    );
    for (let i = 1; i < capi.length; i++)
      assert.ok(dist(capi[i - 1]![1], capi[i]![0]) < EPS, `the rope breaks after piece ${i}`);
    // Up the left side of the traction pulley, down the right side of the deflection pulley, both vertical.
    const [su, sopra, tra, sotto, giu] = fune as [
      Extract<ElementoSchema, { tipo: 'linea' }>,
      Extract<ElementoSchema, { tipo: 'arco' }>,
      Extract<ElementoSchema, { tipo: 'linea' }>,
      Extract<ElementoSchema, { tipo: 'arco' }>,
      Extract<ElementoSchema, { tipo: 'linea' }>,
    ];
    assert.equal(su.da[0], su.a[0]);
    assert.equal(giu.da[0], giu.a[0]);
    assert.ok(Math.abs(su.a[0] - (trazione.c[0] - trazione.r)) < EPS);
    assert.ok(Math.abs(giu.da[0] - (rinvio.c[0] + rinvio.r)) < EPS);
    assert.ok(
      Math.abs(su.da[1] - schema.altezza) < EPS && Math.abs(giu.a[1] - schema.altezza) < EPS,
    );
    // Over the top of the traction pulley: from its left point through the top.
    assert.deepEqual(sopra.c, trazione.c);
    assert.ok(Math.abs(sopra.da + Math.PI) < 1e-9 && sopra.a > -Math.PI / 2);
    assert.deepEqual(sotto.c, rinvio.c);
    assert.ok(Math.abs(sotto.a) < 1e-9);
    // The free piece touches both pulleys: perpendicular to the radius at both ends.
    const dir: Punto = [tra.a[0] - tra.da[0], tra.a[1] - tra.da[1]];
    for (const [punto, c] of [
      [tra.da, trazione],
      [tra.a, rinvio],
    ] as const) {
      assert.ok(Math.abs(dist(punto, c.c) - c.r) < EPS, 'on the rim');
      const raggio: Punto = [punto[0] - c.c[0], punto[1] - c.c[1]];
      const cos = (raggio[0] * dir[0] + raggio[1] * dir[1]) / (c.r * Math.hypot(...dir));
      assert.ok(Math.abs(cos) < 0.002, `tangent (cos ${cos})`);
    }
  });

  it('measures A, B and the rope drop where the form asks for them', () => {
    const a = linea('a');
    const b = linea('b');
    const calata = linea('calata');
    // A: vertical, from the centre of the traction pulley to the level of the deflection pulley's centre.
    assert.deepEqual(a.da, trazione.c);
    assert.equal(a.a[0], trazione.c[0]);
    assert.equal(a.a[1], rinvio.c[1]);
    // B: horizontal, from there to the centre of the deflection pulley.
    assert.deepEqual(b.da, a.a);
    assert.deepEqual(b.a, rinvio.c);
    // The rope drop: between the two falling ropes — and B is the drop less the two radii.
    assert.equal(calata.da[1], calata.a[1]);
    assert.ok(Math.abs(calata.da[0] - (trazione.c[0] - trazione.r)) < EPS);
    assert.ok(Math.abs(calata.a[0] - (rinvio.c[0] + rinvio.r)) < EPS);
    const lungo = (l: { da: Punto; a: Punto }) => dist(l.da, l.a);
    assert.ok(Math.abs(lungo(calata) - trazione.r - rinvio.r - lungo(b)) < EPS);
    for (const q of [a, b, calata]) assert.equal(q.frecce, true);
    // The radii: r1 to the left point (where the wrap starts), r2 on the deflection pulley.
    const r1 = linea('r1');
    assert.deepEqual(r1.da, trazione.c);
    assert.ok(Math.abs(dist(r1.da, r1.a) - trazione.r) < EPS);
    const r2 = linea('r2');
    assert.deepEqual(r2.da, rinvio.c);
    assert.ok(Math.abs(dist(r2.da, r2.a) - rinvio.r) < EPS);
  });

  it('marks α between r1 and the radius where the rope leaves the traction pulley', () => {
    const arco = of('arco').find((e) => e.chiave === 'alfa');
    assert.ok(arco);
    const fune = of('arco').find((e) => e.ruolo === 'fune' && e.c === trazione.c);
    assert.ok(fune);
    assert.deepEqual(arco.c, trazione.c);
    assert.ok(arco.r < trazione.r);
    assert.equal(arco.da, fune.da);
    assert.equal(arco.a, fune.a);
    const raggio = of('linea').find((e) => e.chiave === 'alfa');
    assert.ok(raggio);
    assert.ok(dist(raggio.a, fine(fune, fune.a)) < EPS);
  });

  it('stays inside its box and labels every measure with the words of the form', () => {
    const dentro = (p: Punto) =>
      p[0] >= 0 && p[0] <= schema.larghezza && p[1] >= 0 && p[1] <= schema.altezza;
    for (const e of schema.elementi) {
      if (e.tipo === 'linea') assert.ok(dentro(e.da) && dentro(e.a), JSON.stringify(e));
      if (e.tipo === 'cerchio' || e.tipo === 'arco')
        assert.ok(dentro([e.c[0] - e.r, e.c[1] - e.r]) && dentro([e.c[0] + e.r, e.c[1] + e.r]));
      if (e.tipo === 'testo' || e.tipo === 'punto') assert.ok(dentro(e.p), JSON.stringify(e));
    }
    const testi = Object.fromEntries(of('testo').map((e) => [e.chiave, e.righe.join(' ')]));
    assert.deepEqual(testi, {
      trazione: 'Puleggia di trazione',
      rinvio: 'Puleggia di rinvio',
      nota: 'Schema non in scala',
      d1: 'D1',
      d2: 'D2',
      r1: 'r1',
      r2: 'r2',
      a: 'A',
      b: 'B',
      calata: 'Calata funi',
      alfa: 'α',
    });
    // The letters are the ones that open the labels of the fields and of the result rows.
    assert.match(t('argano.campo.avvolgimentoA'), /^A —/);
    assert.match(t('argano.campo.avvolgimentoD2'), /^D2 —/);
    assert.match(t('argano.campo.diametroPuleggia'), /^D1 —/);
    assert.match(t('argano.campo.avvolgimentoCalata'), /^Calata funi/);
    assert.match(t('argano.r.avvB'), /^B —/);
    assert.match(t('argano.r.avvR1'), /^r1 —/);
    assert.match(t('argano.r.avvR2'), /^r2 —/);
    // Never the formula: the drawing shows which measure is which, not how the angle is computed.
    const parole = JSON.stringify(schema) + t('argano.schema.descrizione');
    assert.doesNotMatch(parole, /atan|arctan|arcotangente|π|√|radice|seno|coseno|excel|RT-E/i);
  });

  it('lights up the measure of the field being filled', () => {
    const chiavi = new Set(
      schema.elementi.flatMap((e) => ('chiave' in e && e.chiave ? [e.chiave] : [])),
    );
    for (const [campo, lista] of Object.entries(CAMPI_SCHEMA)) {
      assert.ok(limiteDi(campo), `${campo} is a field of the form`);
      for (const chiave of lista) assert.ok(chiavi.has(chiave), `${campo} → ${chiave}`);
    }
    assert.deepEqual(schema.campi, CAMPI_SCHEMA);
  });

  it('keeps the box of the canvas in the proportions of the drawing', () => {
    const css = readFileSync(join(import.meta.dirname, '../public/css/avvolgimento.css'), 'utf8');
    const m = /\.avvolgimento__schema canvas\s*\{[^}]*aspect-ratio:\s*(\d+)\s*\/\s*(\d+)/.exec(css);
    assert.ok(m, 'aspect-ratio of the canvas');
    assert.equal(Number(m[1]) / Number(m[2]), schema.larghezza / schema.altezza);
  });
});

describe('the schematic in the PDF', () => {
  it(
    'puts every label in the box, apart from the others and off every line',
    { skip: !fontsHere && 'DejaVu fonts are not installed here' },
    async () => {
      const doc = new PDFDocument({ size: 'A4', margin: 0 });
      doc.registerFont('Sans', join(fontDir, 'DejaVuSans.ttf'));
      doc.registerFont('Sans-Bold', join(fontDir, 'DejaVuSans-Bold.ttf'));
      const x0 = 100;
      const y0 = 100;
      const fondo = disegnaSchemaAvvolgimento(doc, schema, x0, y0, LARGHEZZA_SCHEMA_PDF);
      const h = altezzaSchemaPdf(schema, LARGHEZZA_SCHEMA_PDF);
      assert.equal(fondo, y0 + h);
      const pdf = await inBuffer(doc);
      const bbox = spawnSync('pdftotext', ['-bbox', '-', '-'], { input: pdf });
      if (bbox.error !== undefined) return;
      const parole = [
        ...bbox.stdout
          .toString('utf8')
          .matchAll(
            /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g,
          ),
      ].map((m) => ({
        testo: m[5]!,
        box: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as const,
      }));
      const scritto = parole.map((p) => p.testo).join(' ');
      for (const atteso of [
        'Puleggia',
        'trazione',
        'rinvio',
        'D1',
        'D2',
        'r1',
        'r2',
        'A',
        'B',
        'Calata',
      ])
        assert.ok(scritto.split(' ').includes(atteso), `${atteso} in ${scritto}`);
      assert.ok(scritto.includes('α'), scritto);
      const s = LARGHEZZA_SCHEMA_PDF / schema.larghezza;
      const pt = (p: Punto): Punto => [x0 + p[0] * s, y0 + p[1] * s];
      // Every drawn stroke as short segments (arcs and circles cut in 64), in points.
      const segmenti: Array<[Punto, Punto]> = [];
      const curva = (c: Punto, r: number, da: number, a: number) => {
        for (let i = 0; i < 64; i++) {
          const t0 = da + ((a - da) * i) / 64;
          const t1 = da + ((a - da) * (i + 1)) / 64;
          segmenti.push([
            pt([c[0] + r * Math.cos(t0), c[1] + r * Math.sin(t0)]),
            pt([c[0] + r * Math.cos(t1), c[1] + r * Math.sin(t1)]),
          ]);
        }
      };
      for (const e of schema.elementi) {
        if (e.tipo === 'linea') segmenti.push([pt(e.da), pt(e.a)]);
        if (e.tipo === 'arco') curva(e.c, e.r, e.da, e.a);
        if (e.tipo === 'cerchio') curva(e.c, e.r, 0, 2 * Math.PI);
      }
      // The box of the glyphs is a little taller than the ink: shrink it before checking.
      const stretta = ([x1, y1, x2, y2]: readonly number[]) =>
        [x1! + 0.4, y1! + 1, x2! - 0.4, y2! - 1] as const;
      const tocca = (b: readonly number[], [p, q]: [Punto, Punto]) => {
        for (let i = 0; i <= 40; i++) {
          const x = p[0] + ((q[0] - p[0]) * i) / 40;
          const y = p[1] + ((q[1] - p[1]) * i) / 40;
          if (x > b[0]! && x < b[2]! && y > b[1]! && y < b[3]!) return true;
        }
        return false;
      };
      for (const parola of parole) {
        const b = stretta(parola.box);
        assert.ok(
          b[0] >= x0 - 0.5 && b[2] <= x0 + LARGHEZZA_SCHEMA_PDF + 0.5,
          `${parola.testo} in width`,
        );
        assert.ok(b[1] >= y0 - 0.5 && b[3] <= y0 + h + 0.5, `${parola.testo} in height`);
        for (const seg of segmenti) assert.ok(!tocca(b, seg), `${parola.testo} touches a line`);
        for (const altra of parole) {
          if (altra === parola) continue;
          const o = stretta(altra.box);
          const sovrapposte = b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3];
          assert.ok(!sovrapposte, `${parola.testo} over ${altra.testo}`);
        }
      }
    },
  );
});
