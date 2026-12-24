// "Scheda presa impianto" (the owner, 20 December 2026 — the professional sheet "B" plus three things of "A": the
// "NON preso in carico" outcome, the handover by the previous maintainer and the subentro paperwork with the Comune).
// One list of sections and fields builds the form, the page, the PDF and the fingerprint; everything from outside is
// read through it, and what the database holds is read again with distrust before it is shown, signed or printed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  CAMPI,
  COLONNE,
  CONTROLLI,
  ESITI,
  MAX_ANOMALIE,
  PRIORITA,
  SCALE,
  SEZIONI,
} from '../src/prese/campi.js';
import { anomalieSalvate, datiSalvati } from '../src/prese/dati.js';
import { formValuesFromPresa, parsePresa, valoriDaScheda } from '../src/prese/form.js';
import { improntaPresa, sigilloPresa, sigilloPresaValido } from '../src/prese/sigillo.js';
import type { Firma } from '../src/interventi/firma.js';

const it_ = JSON.parse(readFileSync('locales/it/prese.json', 'utf8')) as {
  prese: Record<string, Record<string, unknown>>;
};
const label = (path: string): unknown =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], it_);

describe('the list of the scheda presa impianto', () => {
  it('has unique keys, a label for every section, group, field, option and check', () => {
    const keys = [...CAMPI.map((c) => c.k), ...CONTROLLI.map((c) => c.k)];
    assert.equal(new Set(keys).size, keys.length, 'one key, one thing');
    for (const k of keys) assert.match(k, /^[a-z][a-zA-Z0-9]*$/, k);
    for (const s of SEZIONI) {
      assert.equal(typeof label(`prese.sezione.${s.k}`), 'string', `section ${s.k}`);
      for (const g of s.gruppi)
        if (g.titolo !== false)
          assert.equal(typeof label(`prese.gruppo.${g.k}`), 'string', `group ${g.k}`);
    }
    for (const c of CAMPI) {
      assert.equal(typeof label(`prese.campo.${c.k}`), 'string', `field ${c.k}`);
      if (c.tipo === 'scelta' || c.tipo === 'spunte')
        for (const o of c.opzioni)
          assert.equal(typeof label(`prese.opzione.${c.k}.${o}`), 'string', `${c.k}.${o}`);
    }
    for (const c of CONTROLLI) {
      assert.equal(typeof label(`prese.controllo.${c.k}`), 'string', `check ${c.k}`);
      if (c.aiuto) assert.equal(typeof label(`prese.aiuto.${c.k}`), 'string', `help ${c.k}`);
    }
    for (const e of Object.values(SCALE).flat())
      assert.equal(typeof label(`prese.scala.${e}`), 'string', e);
    for (const p of PRIORITA) assert.equal(typeof label(`prese.priorita.${p}`), 'string', p);
  });

  it('keeps the columns of the list in the fields, and the outcome with "NON preso in carico"', () => {
    const tipi = new Map(CAMPI.map((c) => [c.k, c.tipo]));
    for (const k of COLONNE) assert.ok(tipi.has(k), k);
    assert.equal(tipi.get('data'), 'data');
    assert.deepEqual(
      [...ESITI],
      ['completata', 'documentiMancanti', 'riserve', 'sospesa', 'nonPresa'],
    );
    assert.deepEqual(
      CAMPI.find((c) => c.k === 'esito'),
      { k: 'esito', tipo: 'scelta', opzioni: ESITI },
    );
  });

  it('carries what the owner took from the second sheet: handover and the subentro with the Comune', () => {
    const keys = new Set(CAMPI.map((c) => c.k));
    for (const k of [
      'precedente',
      'cessazione',
      'consegnaPrecedente',
      'mancantiPrecedente',
      'subentroComune',
      'subentroPratica',
      'subentroTermine',
      'subentroInvio',
    ])
      assert.ok(keys.has(k), k);
    assert.deepEqual(
      CAMPI.find((c) => c.k === 'consegnaPrecedente'),
      {
        k: 'consegnaPrecedente',
        tipo: 'scelta',
        opzioni: ['completa', 'parziale', 'nonAvvenuta', 'nonApplicabile'],
      },
    );
  });

  it('has the checks of the sheet, section by section', () => {
    const per = (sezione: string) =>
      SEZIONI.find((s) => s.k === sezione)!.gruppi.flatMap((g) => g.controlli ?? []);
    assert.equal(per('documenti').length, 14);
    assert.equal(per('componenti').length, 19);
    assert.equal(per('vano').length, 20);
    assert.equal(per('sicurezza').length, 16);
    assert.equal(per('prove').length, 14);
    assert.equal(per('chiusura').length, 9);
    for (const c of CONTROLLI)
      assert.equal(c.scala, c.k.startsWith('allegato') ? 'presenza' : 'esito', c.k);
  });

  it('keeps an offline draft like the other documents (the form and the service worker)', () => {
    for (const file of ['public/js/bozze.js', 'public/js/sw.js'])
      assert.match(readFileSync(file, 'utf8'), /const MODULI =\s+\/\^\\\/\([a-z|]*\bprese\b/, file);
  });

  it('never cites a source page or the ISO 8100 claim of the sheet it comes from', () => {
    assert.ok(!SEZIONI.some((s) => s.k === 'fonti'));
    assert.doesNotMatch(readFileSync('locales/it/prese.json', 'utf8'), /8100/);
  });
});

describe('reading the form', () => {
  it('needs only the day of the visit', () => {
    const r = parsePresa({ data: '2026-12-20' });
    assert.ok(r.ok);
    assert.equal(r.data.data.toISOString().slice(0, 10), '2026-12-20');
    assert.deepEqual(r.data.dati, {});
    assert.deepEqual(r.data.anomalie, []);
    assert.equal(r.data.esito, null);
    const senza = parsePresa({});
    assert.ok(!senza.ok);
    assert.equal(senza.errors.data, 'required');
  });

  it('keeps texts, dates, choices, ticks and checks — in the order of the list, without blanks', () => {
    const r = parsePresa({
      data: '2026-12-20',
      cliente: '  Condominio   Aurora ',
      indirizzo: 'Via Roma 1, Milano',
      matricola: 'MI 12345',
      numeroImpianto: '0042',
      esito: 'completata',
      amministratore: 'Studio Verdi',
      decorrenza: '2027-01-01',
      destinazione: 'residenziale',
      accessi: ['fossa', 'localeMacchine'],
      'c-libretto-e': 'ok',
      'c-libretto-n': 'Copia digitale',
      'c-schemi-e': '',
      'c-schemi-n': '',
      'c-allegatoTarga-e': 'si',
      sconosciuto: 'x',
    });
    assert.ok(r.ok, JSON.stringify(!r.ok && r.errors));
    assert.equal(r.data.cliente, 'Condominio Aurora');
    assert.equal(r.data.numeroImpianto, '0042');
    assert.equal(r.data.esito, 'completata');
    assert.deepEqual(r.data.dati, {
      amministratore: 'Studio Verdi',
      decorrenza: '2027-01-01',
      destinazione: 'residenziale',
      accessi: ['localeMacchine', 'fossa'],
      libretto: { e: 'ok', n: 'Copia digitale' },
      allegatoTarga: { e: 'si' },
    });
  });

  it('refuses what the list does not allow, with the codes of the scheda', () => {
    const r = parsePresa({
      data: '2026-02-30',
      cliente: 'x'.repeat(201),
      decorrenza: '1.1.2027',
      destinazione: 'castello',
      accessi: ['fossa', 'cantina'],
      'c-libretto-e': 'forse',
      'c-allegatoTarga-e': 'ok',
      'c-libretto-n': ['a', 'b'],
    });
    assert.ok(!r.ok);
    assert.deepEqual(r.errors, {
      data: 'invalidDate',
      cliente: 'tooLong',
      decorrenza: 'invalidDate',
      destinazione: 'option',
      accessi: 'option',
      'c-libretto-e': 'option',
      'c-libretto-n': 'invalid',
      'c-allegatoTarga-e': 'option',
    });
  });

  it('asks the final summary when the takeover is not clean, and the reason of a stop', () => {
    for (const esito of ['riserve', 'sospesa', 'nonPresa']) {
      const r = parsePresa({ data: '2026-12-20', esito });
      assert.ok(!r.ok, esito);
      assert.equal(r.errors.sintesi, 'required', esito);
      assert.ok(parsePresa({ data: '2026-12-20', esito, sintesi: 'Funi da sostituire' }).ok);
    }
    assert.ok(parsePresa({ data: '2026-12-20', esito: 'documentiMancanti' }).ok);
    const fermo = parsePresa({ data: '2026-12-20', statoImpianto: 'fermato' });
    assert.ok(!fermo.ok);
    assert.equal(fermo.errors.motivazione, 'required');
  });

  it('reads the register of anomalies: empty rows dropped, a row needs its description, at most 20', () => {
    const body: Record<string, string> = { data: '2026-12-20' };
    body['a-1-zona'] = 'Fossa';
    body['a-1-anomalia'] = 'Acqua in fossa';
    body['a-1-priorita'] = 'p1';
    body['a-2-zona'] = '';
    body['a-3-anomalia'] = 'Luce vano guasta';
    body[`a-${MAX_ANOMALIE + 1}-anomalia`] = 'oltre il limite';
    const r = parsePresa(body);
    assert.ok(r.ok);
    assert.deepEqual(r.data.anomalie, [
      { zona: 'Fossa', anomalia: 'Acqua in fossa', priorita: 'p1' },
      { anomalia: 'Luce vano guasta' },
    ]);
    const senza = parsePresa({ data: '2026-12-20', 'a-1-priorita': 'p0', 'a-1-zona': 'Quadro' });
    assert.ok(!senza.ok);
    assert.equal(senza.errors['a-1-anomalia'], 'required');
    const priorita = parsePresa({ data: '2026-12-20', 'a-1-anomalia': 'x', 'a-1-priorita': 'p9' });
    assert.ok(!priorita.ok);
    assert.equal(priorita.errors['a-1-priorita'], 'option');
  });

  it('gives back the saved draft as the form had it', () => {
    const body = {
      data: '2026-12-20',
      cliente: 'Condominio Aurora',
      esito: 'riserve',
      sintesi: 'Riserva sulle funi',
      accessi: ['vano', 'tetto'],
      dataFirma: '2026-12-01',
      'c-freno-e': 'anom',
      'c-freno-n': 'Rumore in apertura',
      'a-1-anomalia': 'Freno rumoroso',
      'a-1-priorita': 'p2',
    };
    const r = parsePresa(body);
    assert.ok(r.ok);
    const row = {
      ...r.data,
      indirizzo: null,
      matricola: null,
      numeroImpianto: null,
    };
    const again = parsePresa(formValuesFromPresa(row));
    assert.ok(again.ok);
    assert.deepEqual(again.data, r.data);
  });
});

describe('reading the database with distrust', () => {
  it('shows only known keys with values of their kind', () => {
    assert.deepEqual(
      datiSalvati({
        amministratore: 'Studio Verdi',
        destinazione: 'castello',
        accessi: ['fossa', 'cantina', 'fossa'],
        decorrenza: '2027-13-40',
        dataFirma: '2026-12-01',
        libretto: { e: 'ok', n: 'x'.repeat(5000) },
        freno: { e: 'boh', n: 'Rumore' },
        allegatoTarga: { e: 'si', n: 'targa.jpg' },
        cliente: 'colonna, non dati',
        ignoto: 'x',
      }),
      {
        amministratore: 'Studio Verdi',
        accessi: ['fossa'],
        dataFirma: '2026-12-01',
        libretto: { e: 'ok' },
        freno: { n: 'Rumore' },
        allegatoTarga: { e: 'si', n: 'targa.jpg' },
      },
    );
    for (const bad of [null, 'x', [], 42]) assert.deepEqual(datiSalvati(bad), {});
  });

  it('keeps only valid anomalies, at most 20', () => {
    const righe = [
      { anomalia: 'Acqua in fossa', priorita: 'p1', zona: 'Fossa' },
      { anomalia: '', priorita: 'p0' },
      { anomalia: 'x', priorita: 'p7' },
      'testo',
      ...Array.from({ length: 30 }, (_, i) => ({ anomalia: `n${i}` })),
    ];
    const lette = anomalieSalvate(righe);
    assert.equal(lette.length, MAX_ANOMALIE);
    assert.deepEqual(lette[0], { zona: 'Fossa', anomalia: 'Acqua in fossa', priorita: 'p1' });
    assert.deepEqual(lette[1], { anomalia: 'x' });
    assert.deepEqual(anomalieSalvate({ a: 1 }), []);
  });
});

describe('from the scheda of the lift', () => {
  it('takes only the facts of the scheda, never a guess', () => {
    const valori = valoriDaScheda(
      {
        indirizzo: 'Via Roma 1, Milano',
        matricola: 'MI 12345',
        numeroImpianto: '0042',
        numeroFabbricazione: 'F-778',
        annoInstallazione: 1998,
        installatore: null,
        marca: 'Schindler',
        soggettoVerifiche: 'Ente Verifiche Srl',
        portataKg: 630,
        capienzaPersone: 8,
        fermate: 6,
        funiNumero: 4,
        funiDiametroMm: '10.00',
        tipoImpianto: ['GEARLESS'],
      },
      '2026-12-20',
    );
    assert.deepEqual(valori, {
      data: '2026-12-20',
      indirizzo: 'Via Roma 1, Milano',
      matricola: 'MI 12345',
      numeroImpianto: '0042',
      numeroFabbrica: 'F-778',
      annoInstallazione: '1998',
      costruttore: 'Schindler',
      verificatoreTarga: 'Ente Verifiche Srl',
      portata: '630',
      persone: '8',
      fermate: '6',
      funi: '4',
      funiDiametro: '10 mm',
      localeMacchine: 'mrl',
    });
    const vuota = valoriDaScheda(
      {
        indirizzo: null,
        matricola: null,
        numeroImpianto: null,
        numeroFabbricazione: null,
        annoInstallazione: null,
        installatore: 'Installa Srl',
        marca: 'Otis',
        soggettoVerifiche: null,
        portataKg: null,
        capienzaPersone: null,
        fermate: null,
        funiNumero: null,
        funiDiametroMm: null,
        tipoImpianto: ['IDRAULICO'],
      },
      '2026-12-20',
    );
    assert.deepEqual(vuota, { data: '2026-12-20', costruttore: 'Installa Srl' });
  });
});

const KEY = Buffer.alloc(32, 7);
const STROKE: Firma = { s: [[10, 10, 200, 120, 300, 60]] };

function riga() {
  return {
    id: 'presa_1',
    aziendaId: 'azienda_1',
    data: new Date('2026-12-20T00:00:00.000Z'),
    cliente: 'Condominio Aurora',
    indirizzo: 'Via Roma 1, Milano',
    matricola: 'MI 12345',
    numeroImpianto: '0042',
    esito: 'completata',
    dati: { amministratore: 'Studio Verdi', libretto: { e: 'ok', n: 'Copia' }, accessi: ['vano'] },
    anomalie: [{ anomalia: 'Acqua in fossa', priorita: 'p1' }],
  };
}

describe('the fingerprint and the seal', () => {
  it('match the golden values: the canon is part of the format', () => {
    const impronta = improntaPresa(riga());
    assert.equal(impronta, IMPRONTA_ATTESA);
    const firme = {
      firmaTecnico: STROKE,
      firmaTecnicoNome: 'Mario Rossi',
      firmaCliente: STROKE,
      firmaClienteNome: 'Anna Bianchi',
      confermatoAt: new Date('2026-12-20T10:00:00.000Z'),
      confermatoById: 'user_1',
    };
    assert.equal(sigilloPresa(KEY, impronta, firme), SIGILLO_ATTESO);
  });

  it('does not change with the order of the keys, unknown keys, empty fields or the link to the scheda', () => {
    const base = improntaPresa(riga());
    const r = riga();
    assert.equal(
      improntaPresa({
        ...r,
        dati: {
          accessi: ['vano'],
          libretto: { n: 'Copia', e: 'ok' },
          amministratore: 'Studio Verdi',
        },
      }),
      base,
    );
    assert.equal(improntaPresa({ ...r, dati: { ...r.dati, ignoto: 'x', edificio: '' } }), base);
    assert.equal(improntaPresa({ ...r, schedaId: 'scheda_9' } as ReturnType<typeof riga>), base);
    assert.notEqual(improntaPresa({ ...r, dati: { ...r.dati, edificio: 'Scala B' } }), base);
    assert.notEqual(improntaPresa({ ...r, anomalie: [] }), base);
    assert.notEqual(improntaPresa({ ...r, esito: 'riserve' }), base);
  });

  it('holds only for the signed content, the signatures and who confirmed', () => {
    const r = riga();
    const impronta = improntaPresa(r);
    const firme = {
      firmaTecnico: STROKE,
      firmaTecnicoNome: 'Mario Rossi',
      firmaCliente: { s: [[5, 5, 300, 100]] },
      firmaClienteNome: 'Anna Bianchi',
      confermatoAt: new Date('2026-12-20T10:00:00.000Z'),
      confermatoById: 'user_1',
    };
    const row = { ...r, ...firme, impronta, sigillo: sigilloPresa(KEY, impronta, firme) };
    assert.equal(sigilloPresaValido(KEY, row), true);
    assert.equal(sigilloPresaValido(Buffer.alloc(32, 8), row), false);
    assert.equal(sigilloPresaValido(KEY, { ...row, cliente: 'Altro' }), false);
    assert.equal(sigilloPresaValido(KEY, { ...row, firmaClienteNome: 'Altra' }), false);
    assert.equal(sigilloPresaValido(KEY, { ...row, sigillo: null }), false);
    assert.equal(sigilloPresaValido(KEY, { ...row, confermatoAt: null }), false);
  });
});

// Computed once from the canon `rilievi/presa/v1` and pinned: a change here breaks every confirmed sheet.
const IMPRONTA_ATTESA = '713330436d7d088d684fa6e5f0c451c035bd328c8b9e9f460fabb135e4063a7b';
const SIGILLO_ATTESO = 'e98b173107aeed89b33fb5a85485ae8c45e88bed965197bc160d0aed4f665dd3';
