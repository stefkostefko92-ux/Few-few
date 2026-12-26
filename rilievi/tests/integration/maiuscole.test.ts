// "Only capital letters" on a scheda (the owner, 16 December 2026; src/schede/maiuscole.ts): ticked at the top of the
// form, the texts of the scheda and of its order modules are saved in capitals — the server does it, so it holds
// without JavaScript too — and the tick is kept with the scheda and comes back in "Modifica". A choice, a number and an
// e-mail address stay as sent. Without the tick the text stays as typed.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { prisma, signedIn, startApp, stopApp } from './harness.js';

before(startApp);
after(stopApp);

const SCHEDA = {
  data: '2026-12-16',
  indirizzo: 'via roma 1, milano',
  matricola: 'mi 4521a',
  noteImpianto: 'locale macchina al quinto piano',
  fermate: '5',
  quadroMarca: 'MOVILIFT',
  quadroOrdine: 'si',
  'om-_': '1',
  'om-argano': 'sassi mf48',
  'om-email': 'ufficio@ascensori-esempio.it',
  'om-controllo': 'plc',
};

describe('only capital letters on a scheda', () => {
  it('saves the texts of the scheda and of its modules in capitals and keeps the tick', async () => {
    const { browser } = await signedIn('TECNICO');
    const reply = await browser.submit('/schede/nuova', '/schede', { ...SCHEDA, maiuscole: '1' });
    assert.equal(reply.status, 303, `create failed with ${reply.status}`);
    const id = /^\/schede\/([a-z0-9]+)$/.exec(reply.location)![1]!;
    const saved = await prisma.scheda.findUniqueOrThrow({ where: { id } });
    assert.equal(saved.maiuscole, true);
    assert.equal(saved.indirizzo, 'VIA ROMA 1, MILANO');
    assert.equal(saved.matricola, 'MI 4521A');
    assert.equal(saved.noteImpianto, 'LOCALE MACCHINA AL QUINTO PIANO');
    assert.equal(saved.fermate, 5);
    const valori = (saved.ordineQuadro as { valori: Record<string, unknown> }).valori;
    assert.equal(valori.argano, 'SASSI MF48');
    assert.equal(valori.email, 'ufficio@ascensori-esempio.it');
    assert.equal(valori.controllo, 'plc');

    // "Modifica": the tick comes back on.
    const edit = await browser.get(`/schede/${id}/modifica`);
    assert.match(
      edit.body,
      /<input type="checkbox" id="f-maiuscole" name="maiuscole" value="1"[^>]* checked>/,
    );

    // Taken off: what is typed from now on stays as typed, and the tick goes.
    const update = await browser.submit(`/schede/${id}/modifica`, `/schede/${id}`, {
      ...SCHEDA,
      noteImpianto: 'chiave dal portiere',
      base: saved.updatedAt.toISOString(),
    });
    assert.equal(update.status, 303, `update failed with ${update.status}`);
    const after = await prisma.scheda.findUniqueOrThrow({ where: { id } });
    assert.equal(after.maiuscole, false);
    assert.equal(after.noteImpianto, 'chiave dal portiere');
    assert.doesNotMatch(
      (await browser.get(`/schede/${id}/modifica`)).body,
      /id="f-maiuscole" name="maiuscole" value="1"[^>]* checked/,
    );
  });

  it('comes back ticked, in capitals, when the form returns with an error', async () => {
    const { browser } = await signedIn('TECNICO');
    const reply = await browser.submit('/schede/nuova', '/schede', {
      ...SCHEDA,
      maiuscole: '1',
      fermate: 'tre',
    });
    assert.equal(reply.status, 422);
    assert.match(reply.body, /id="f-maiuscole" name="maiuscole" value="1"[^>]* checked/);
    assert.match(reply.body, /value="VIA ROMA 1, MILANO"/);
  });
});
