// A form refused for an error elsewhere comes back with what the person wrote, to the last word (review of
// 22 December 2026). The browser sends a new line as two characters (CRLF), the limits count one: the value was
// cut to the limit before the lines were counted as one, so a long note of many lines lost its end without a word
// and the next "Salva" wrote it short.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formValuesDalBody as buono } from '../src/buoni/form-valori.js';
import { MAX as MAX_BUONO } from '../src/buoni/voci.js';
import { formValuesDalBody as preventivo, MAX as MAX_PREVENTIVO } from '../src/preventivi/form.js';
import { formValuesDalBody as presa } from '../src/prese/form.js';

/** Lines of ten characters (with their new line) up to `max`, the last one "la fine". */
function righe(max: number): string {
  const corpo = Array.from(
    { length: Math.floor(max / 10) - 1 },
    (_, i) => `riga ${String(i % 1000).padStart(3, '0')}.`,
  );
  return [...corpo, 'la fine'].join('\n');
}

describe('a refused form comes back whole', () => {
  const casi = [
    ['scheda presa impianto', presa, 'sintesi', 2000],
    ['buono di lavoro', buono, 'interruzioni', MAX_BUONO.interruzioni],
    ['buono di lavoro', buono, 'note', MAX_BUONO.note],
    ['preventivo', preventivo, 'note', MAX_PREVENTIVO.note],
  ] as const;
  for (const [nome, valori, campo, max] of casi)
    it(`${nome}: ${campo} of many lines, near its limit`, () => {
      const testo = righe(max);
      assert.ok(testo.length <= max && testo.length > max - 20, `${testo.length}`);
      const inviato = testo.replace(/\n/g, '\r\n');
      assert.ok(inviato.length > max);
      assert.equal(valori({ [campo]: inviato })[campo], testo);
    });

  it('keeps a bound on what comes back', () => {
    for (const valori of [presa, buono, preventivo])
      assert.ok(
        String(valori({ note: 'x'.repeat(50_000), sintesi: 'x'.repeat(50_000) }).note ?? '')
          .length <= 5000,
      );
  });
});
