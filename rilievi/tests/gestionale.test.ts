// The address of the company's gestionale (ERP Ascensori, stage 0 — erp-ascensori/docs/spec/rilievi.md): Rilievi
// only POINTS at it. The address is checked before it is saved, the link is built only from a saved address.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MASSIMO_URL_GESTIONALE,
  linkGestionale,
  urlGestionaleDa,
} from '../src/aziende/gestionale.js';

describe('the address of the gestionale', () => {
  it('keeps an https address without the trailing slash, lower-case host, path kept', () => {
    assert.deepEqual(urlGestionaleDa('  https://erp.cliente.it/  '), {
      ok: true,
      url: 'https://erp.cliente.it',
    });
    assert.deepEqual(urlGestionaleDa('HTTPS://ERP.Cliente.IT/gestionale//'), {
      ok: true,
      url: 'https://erp.cliente.it/gestionale',
    });
    assert.deepEqual(urlGestionaleDa('https://erp.cliente.it:8443'), {
      ok: true,
      url: 'https://erp.cliente.it:8443',
    });
  });

  it('an empty field removes the address', () => {
    for (const vuoto of ['', '   ', undefined])
      assert.deepEqual(urlGestionaleDa(vuoto), { ok: true, url: null });
  });

  it('refuses anything but a plain https address', () => {
    assert.equal(MASSIMO_URL_GESTIONALE, 200);
    for (const bad of [
      'http://erp.cliente.it',
      'javascript:alert(1)',
      'erp.cliente.it',
      'https://utente:segreto@erp.cliente.it',
      'https://erp.cliente.it/?x=1',
      'https://erp.cliente.it/#a',
      'https://erp.cliente.it/a@b',
      'https://erp.cliente.it/a b',
      `https://${'a'.repeat(200)}.it`,
      ['https://erp.cliente.it'],
      42,
    ])
      assert.deepEqual(urlGestionaleDa(bad), { ok: false }, String(bad));
  });

  it('links to the impianto by matricola, encoded; no address or no matricola — no link', () => {
    assert.equal(
      linkGestionale('https://erp.cliente.it', ' AB 12/3 '),
      'https://erp.cliente.it/impianti/matricola/AB%2012%2F3',
    );
    assert.equal(
      linkGestionale('https://erp.cliente.it/gestionale', '0071234'),
      'https://erp.cliente.it/gestionale/impianti/matricola/0071234',
    );
    assert.equal(linkGestionale(null, '0071234'), null);
    assert.equal(linkGestionale('https://erp.cliente.it', null), null);
    assert.equal(linkGestionale('https://erp.cliente.it', '   '), null);
    // `.` and `..` are not encoded and the browser would normalise the path to another page.
    assert.equal(linkGestionale('https://erp.cliente.it', '..'), null);
    assert.equal(linkGestionale('https://erp.cliente.it', ' . '), null);
  });
});
