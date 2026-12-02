// „Cerca nel gestionale“ (ERP Ascensori, stage 3 — path B): Rilievi asks the company's gestionale for the plant with
// a matricola and opens the new sheet already filled — through the SAME link as path A, so the filling is one code.
// The answer of the gestionale is foreign input: read with distrust, never trusted for the address it would call.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';
import {
  chiaveGestionaleValida,
  indirizzoConsentito,
  linkNuovaSchedaDa,
  ordinaPerMatricola,
  prefissoChiaveGestionale,
  rispostaImpianti,
} from '../src/aziende/gestionale-ricerca.js';
import { cercaNelGestionale } from '../src/aziende/gestionale-client.js';

const CHIAVE = `ea_live_${'A'.repeat(43)}`;
const riga = (over: Record<string, unknown> = {}) => ({
  id: 'imp1',
  matricola: 'MI 2019/0042',
  marca: 'Otis',
  modello: 'Gen2',
  anno: 1998,
  indirizzo: 'Via Roma 1',
  portata: 630,
  persone: 8,
  fermate: 6,
  condominio: { nome: 'Condominio Aurora', citta: 'Milano' },
  ...over,
});

describe('the key of the gestionale', () => {
  it('is the ERP public API key (ea_live_ + 43 base64url); only its start is ever shown', () => {
    assert.equal(chiaveGestionaleValida(CHIAVE), true);
    for (const no of [
      ` ${CHIAVE}`,
      `ea_test_${'A'.repeat(43)}`,
      `ea_live_${'A'.repeat(42)}`,
      'x',
      null,
    ])
      assert.equal(chiaveGestionaleValida(no), false, String(no));
    assert.equal(prefissoChiaveGestionale(CHIAVE), 'ea_live_AAAAAAAA…');
  });
});

describe('the answer of the gestionale', () => {
  it('takes the plants of the public API and refuses another shape', () => {
    const ok = rispostaImpianti({ righe: [riga()], totale: 1, page: 1, size: 10 });
    assert.ok(ok);
    assert.equal(ok[0]!.matricola, 'MI 2019/0042');
    assert.equal(rispostaImpianti({ righe: [{ id: 1 }], totale: 1 }), null);
    assert.equal(rispostaImpianti('<html>'), null);
    assert.equal(
      rispostaImpianti({ righe: Array.from({ length: 101 }, () => riga()), totale: 101 }),
      null,
    );
  });

  it('puts the exact matricola first (no case, no spaces), at most 10', () => {
    const righe = [
      riga({ id: 'a', matricola: 'MI 2019/00421' }),
      riga({ id: 'b', matricola: 'mi2019/0042' }),
      ...Array.from({ length: 12 }, (_, i) =>
        riga({ id: `z${i}`, matricola: `MI 2019/0042-${i}` }),
      ),
    ];
    const ordinate = ordinaPerMatricola(righe, ' MI 2019/0042 ');
    assert.equal(ordinate.length, 10);
    assert.equal(ordinate[0]!.id, 'b');
  });

  it('turns a plant into the link of path A — the names of the sheet, only whole numbers', () => {
    assert.equal(
      linkNuovaSchedaDa(riga(), 'az1'),
      '/schede/nuova?azienda=az1&matricola=MI+2019%2F0042&indirizzo=Via+Roma+1&marca=Otis&portataKg=630&capienzaPersone=8&fermate=6&annoInstallazione=1998',
    );
    assert.equal(
      linkNuovaSchedaDa(
        riga({ indirizzo: null, marca: '', portata: null, persone: 2.5, anno: -1 }),
        'az1',
      ),
      '/schede/nuova?azienda=az1&matricola=MI+2019%2F0042&fermate=6',
    );
  });
});

describe('where Rilievi may call', () => {
  it('only public addresses: never loopback, private, link-local, CGNAT, multicast or unspecified', () => {
    for (const ip of [
      '8.8.8.8',
      '151.101.1.69',
      '2a00:1450:4001:80b::200e',
      '::ffff:808:808',
      '2001:4860:4860::8888',
    ])
      assert.equal(indirizzoConsentito(ip), true, ip);
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      'ff02::1',
      'not-an-ip',
      // Ревюто на Кодаджията (2 декември 2026): URL пише IPv4-mapped само в шестнайсетичен вид — и така не минава.
      '::ffff:7f00:1',
      '::ffff:a9fe:a9fe',
      '::FFFF:7F00:1',
      '0:0:0:0:0:ffff:7f00:1',
      '::7f00:1', // IPv4-compatible ::/96
      '::ffff:0:7f00:1', // SIIT ::ffff:0:0:0/96
      '64:ff9b::7f00:1',
      '64:ff9b:1::1',
      '2002:7f00:1::1', // 6to4 — в адреса е IPv4
      '2001:0:4136:e378::1', // Teredo
      new URL('https://[::ffff:127.0.0.1]').hostname.slice(1, -1),
      new URL('https://[::ffff:169.254.169.254]:8443').hostname.slice(1, -1),
    ])
      assert.equal(indirizzoConsentito(ip), false, ip);
  });
});

describe('the call to the gestionale', () => {
  async function server(handler: Parameters<typeof createServer>[1]) {
    const s = createServer(handler);
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    return { s, base: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
  }

  it('asks the public API with the key and the matricola, reads the plants', async () => {
    let visto = { url: '', auth: '' };
    const { s, base } = await server((req, res) => {
      visto = { url: req.url ?? '', auth: req.headers.authorization ?? '' };
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ righe: [riga()], totale: 1, page: 1, size: 10 }));
    });
    try {
      const r = await cercaNelGestionale(base, CHIAVE, 'MI 2019/0042', { soloPerTest: true });
      assert.ok(r.ok);
      assert.equal(r.righe[0]!.matricola, 'MI 2019/0042');
      assert.equal(visto.url, '/api/pubblica/v1/impianti?q=MI+2019%2F0042&size=50');
      assert.equal(visto.auth, `Bearer ${CHIAVE}`);
    } finally {
      s.close();
    }
  });

  it('says why it failed: refused key, redirect, foreign shape, too big', async () => {
    const casi: Array<[number, Record<string, string>, string, string]> = [
      [401, {}, '{}', 'chiave'],
      [403, {}, '{}', 'chiave'],
      [302, { location: 'http://127.0.0.1:1/' }, '', 'risposta'],
      [200, { 'content-type': 'application/json' }, '{"x":1}', 'risposta'],
      [
        200,
        { 'content-type': 'application/json' },
        `{"righe":[],"pad":"${'x'.repeat(600_000)}"}`,
        'risposta',
      ],
      [500, {}, 'boom', 'risposta'],
    ];
    for (const [stato, headers, corpo, motivo] of casi) {
      const { s, base } = await server((_req, res) => {
        res.writeHead(stato, headers);
        res.end(corpo);
      });
      try {
        const r = await cercaNelGestionale(base, CHIAVE, 'MI-1', { soloPerTest: true });
        assert.deepEqual(r, { ok: false, motivo }, `${stato} → ${motivo}`);
      } finally {
        s.close();
      }
    }
  });

  // Ревюто на Кодаджията (2 декември 2026): `timeout` на http.request е за бездействие — сървър, който капе по
  // байт, го заобикаля и държи заявката до безкрай. Срокът е за ЦЯЛАТА заявка.
  it('a server that drips one byte at a time is cut at the deadline, not kept open', async () => {
    let kapki: NodeJS.Timeout | undefined;
    const { s, base } = await server((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      kapki = setInterval(() => res.write(' '), 50);
    });
    try {
      const inizio = Date.now();
      const esito = await cercaNelGestionale(base, CHIAVE, 'MI-1', {
        soloPerTest: true,
        scadenzaMs: 400,
      });
      assert.deepEqual(esito, { ok: false, motivo: 'rete' });
      assert.ok(Date.now() - inizio < 2000, `${Date.now() - inizio} ms`);
    } finally {
      clearInterval(kapki);
      s.closeAllConnections();
      s.close();
    }
  });

  it('without the test switch: plain http and loopback are refused before any byte leaves', async () => {
    let chiamato = false;
    const { s, base } = await server((_req, res) => {
      chiamato = true;
      res.end('{}');
    });
    try {
      assert.deepEqual(await cercaNelGestionale(base, CHIAVE, 'MI-1'), {
        ok: false,
        motivo: 'indirizzo',
      });
      assert.deepEqual(await cercaNelGestionale(base.replace('http:', 'https:'), CHIAVE, 'MI-1'), {
        ok: false,
        motivo: 'indirizzo',
      });
      // Loopback, написан като IPv4-mapped IPv6 — `URL` го прави `[::ffff:7f00:1]`.
      const porta = new URL(base).port;
      assert.deepEqual(
        await cercaNelGestionale(`https://[::ffff:127.0.0.1]:${porta}`, CHIAVE, 'MI-1'),
        { ok: false, motivo: 'indirizzo' },
      );
      assert.equal(chiamato, false);
    } finally {
      s.close();
    }
  });
});
