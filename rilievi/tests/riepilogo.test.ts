import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARGANI, nomeModulo, PELAZZA, SG } from '../src/ordini/moduli.js';
import { moduliStampatiDi, riepilogoModuli } from '../src/ordini/riepilogo.js';
import { riepilogoFromBody, riepilogoSchema } from '../src/schede/stampa.js';

describe('the orders in the sheet print', () => {
  const ordine = {
    modulo: PELAZZA.id,
    valori: { ordine: true, velocita: '1,0', nFermate: '5', note: 'Consegna in cantiere' },
  };
  const scheda = {
    riepilogoOrdini: true,
    moduliStampati: [] as string[],
    quadroMarca: 'PELAZZA' as const,
    quadroModello: null,
    tipoImpianto: [],
    quadroOrdine: true,
    ordineQuadro: ordine,
    arganoPreventivo: false,
    preventivoArgano: { modulo: ARGANI.id, valori: { taglia12: true } },
    sospensioni: null,
    operatoreModulo: null,
    ordineSospensioni: null,
    testataInterventi: [],
    fossaInterventi: [],
    bottoniereOrdine: null,
    ordineBottoniere: null,
    ordineAmi: null,
  };

  it('come in only when the sheet asks for them, with what is filled in', () => {
    assert.deepEqual(riepilogoModuli({ ...scheda, riepilogoOrdini: false }), []);
    assert.deepEqual(riepilogoModuli(scheda), [
      {
        nome: nomeModulo(PELAZZA),
        gruppi: [
          { titolo: 'Intestazione', spunte: ['ORDINE'], testi: [] },
          {
            titolo: 'Porte',
            spunte: [],
            testi: [
              { label: 'Velocità m/s', value: '1,0' },
              { label: 'N° Fermate', value: '5' },
            ],
          },
          {
            titolo: 'Consegna e note',
            spunte: [],
            testi: [{ label: 'NOTE', value: 'Consegna in cantiere' }],
          },
        ],
      },
    ]);
  });

  it('bring the argano sheet by its title alone and the 2SG sheet with its supplier', () => {
    const tutti = {
      ...scheda,
      quadroOrdine: false,
      arganoPreventivo: true,
      // The suspensions to change, the one order form on "2SG" (19 December 2026).
      sospensioni: true,
      operatoreModulo: 'MODULO_2SG' as const,
      ordineSospensioni: { modulo: SG.id, valori: { automatico: true, ordNo: '77' } },
    };
    assert.deepEqual(riepilogoModuli(tutti), [
      {
        nome: 'Modulo rilievi dati argani',
        gruppi: [{ titolo: 'Cabina e corsa', spunte: ['Taglia 1:2'], testi: [] }],
      },
      {
        nome: 'Modulo ordine operatori e sospensioni · 2SG S.r.l.',
        gruppi: [
          { titolo: 'Intestazione', spunte: [], testi: [{ label: 'ORD No', value: '77' }] },
          { titolo: 'Porte di cabina (operatore)', spunte: ['AUTOMATICO'], testi: [] },
        ],
      },
    ]);
  });
});

describe('each order chosen for the sheet print on its own', () => {
  const tutti = {
    riepilogoOrdini: true,
    moduliStampati: [] as string[],
    quadroMarca: 'PELAZZA' as const,
    quadroModello: null,
    tipoImpianto: [],
    quadroOrdine: true,
    ordineQuadro: { modulo: PELAZZA.id, valori: { ordine: true } },
    arganoPreventivo: true,
    preventivoArgano: { modulo: ARGANI.id, valori: { taglia12: true } },
    sospensioni: true as boolean | null,
    operatoreModulo: 'MODULO_2SG' as 'MODULO_2SG' | 'ALTRO' | null,
    ordineSospensioni: { modulo: SG.id, valori: { automatico: true } },
    testataInterventi: [],
    fossaInterventi: [],
    bottoniereOrdine: null,
    ordineBottoniere: null,
    ordineAmi: null,
  };
  const nomi = (scheda: typeof tutti) => riepilogoModuli(scheda).map((modulo) => modulo.nome);

  it('prints only the ticked ones, in the order of the sheet', () => {
    assert.deepEqual(nomi({ ...tutti, moduliStampati: ['preventivoArgano'] }), [
      'Modulo rilievi dati argani',
    ]);
    assert.deepEqual(nomi({ ...tutti, moduliStampati: ['ordineSospensioni', 'ordineQuadro'] }), [
      nomeModulo(PELAZZA),
      nomeModulo(SG),
    ]);
    assert.deepEqual(
      nomi({ ...tutti, riepilogoOrdini: false, moduliStampati: ['ordineQuadro'] }),
      [],
    );
  });

  it('prints the 2SG sheet of a semi-automatic lift (the operator) once', () => {
    // "Vuoi cambiare operatore?" → "Vuoi compilare modulo d'ordine?" → "2SG" (10 November 2026).
    const op = { operatore: true, operatoreOrdine: true, operatoreModulo: 'MODULO_2SG' as const };
    const semi = { ...tutti, sospensioni: null, ...op };
    assert.deepEqual(nomi({ ...semi, moduliStampati: ['ordineSospensioni'] }), [nomeModulo(SG)]);
    assert.deepEqual(
      nomi({ ...semi, operatoreModulo: 'ALTRO', moduliStampati: ['ordineSospensioni'] }),
      [],
      'another form: no 2SG sheet',
    );
    assert.deepEqual(
      nomi({ ...tutti, ...op, moduliStampati: ['ordineSospensioni'] }),
      [nomeModulo(SG)],
      'one column, one sheet',
    );
    assert.deepEqual(
      nomi({ ...tutti, operatoreModulo: null, moduliStampati: ['ordineSospensioni'] }),
      [],
      'the suspensions alone open no sheet (19 December 2026)',
    );
  });

  it('keeps every order for a sheet saved with the one box of before', () => {
    assert.deepEqual(moduliStampatiDi(tutti), [
      'ordineQuadro',
      'preventivoArgano',
      'ordineSospensioni',
      'ordineAmi',
      'ordineBottoniere',
    ]);
    assert.equal(nomi(tutti).length, 3);
  });

  it('reads the ticked boxes of the form, the one box of an old page, and nothing forged', () => {
    const parse = (value: unknown) => riepilogoSchema.safeParse(value);
    assert.deepEqual(parse(['ordineSospensioni', 'ordineQuadro']).data, [
      'ordineQuadro',
      'ordineSospensioni',
    ]);
    assert.deepEqual(parse('preventivoArgano').data, ['preventivoArgano']);
    assert.deepEqual(parse(undefined).data, []);
    assert.deepEqual(parse('1').data, [
      'ordineQuadro',
      'preventivoArgano',
      'ordineSospensioni',
      'ordineAmi',
      'ordineBottoniere',
    ]);
    for (const forged of ['yes', 'constructor', ['ordineQuadro', 'note'], { a: 1 }]) {
      assert.equal(parse(forged).success, false, JSON.stringify(forged));
    }
    assert.deepEqual(riepilogoFromBody({ riepilogoOrdini: ['ordineSospensioni', 'x'] }), [
      'ordineSospensioni',
    ]);
  });
});
