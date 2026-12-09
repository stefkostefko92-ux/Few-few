// The offers in the read-only API (ERP Ascensori, stage 2 — erp-ascensori/docs/spec/rilievi.md): a key reads them
// only with the separate „Preventivi“ right; drafts are never shown; one company only; the amounts as integers.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { BASE, makeAzienda, prisma, signedIn, startApp, stopApp } from './harness.js';

before(startApp);
after(stopApp);

const api = (path: string, chiave: string) =>
  fetch(`${BASE}${path}`, { headers: { authorization: `Bearer ${chiave}` } });

type Browser = Awaited<ReturnType<typeof signedIn>>['browser'];

async function chiave(browser: Browser, aziendaId: string, ambiti: string[] | null) {
  const page = `/impostazioni/api?azienda=${aziendaId}`;
  const reply = await browser.submit(page, '/impostazioni/api', {
    azienda: aziendaId,
    nome: `Chiave ${ambiti?.join('+') ?? 'senza scelta'}`,
    ...(ambiti ? { ambiti } : {}),
  });
  assert.equal(reply.status, 200, reply.body.slice(0, 300));
  const k = /id="api-chiave" type="text" readonly value="(rk_[a-z0-9]{12}_[A-Za-z0-9_-]{43})"/.exec(
    reply.body,
  )?.[1];
  assert.ok(k, 'the key is shown once');
  return k;
}

let numero = 0;
const RIGHE = [
  {
    codice: 'FUN-10',
    descrizione: 'Fune 10 mm',
    unita: 'm',
    quantita: 2505,
    prezzo: 1200,
    sconto: 1000,
    iva: 22,
  },
  {
    codice: null,
    descrizione: 'Manodopera',
    unita: 'h',
    quantita: 3000,
    prezzo: 4500,
    sconto: 0,
    iva: 22,
  },
];

async function preventivo(
  aziendaId: string,
  stato: 'BOZZA' | 'INVIATO' | 'ACCETTATO' | 'RIFIUTATO',
  extra: { schedaId?: string; cliente?: string } = {},
) {
  numero += 1;
  return prisma.preventivo.create({
    data: {
      aziendaId,
      numero,
      data: new Date('2026-12-01T00:00:00Z'),
      cliente: extra.cliente ?? 'Condominio Aurora',
      clienteIndirizzo: 'Via Verdi 3, Milano',
      clientePiva: '01234567890',
      clienteEmail: 'amministrazione@aurora.it',
      oggetto: 'Sostituzione funi',
      impianto: 'Via Verdi 3',
      righe: RIGHE,
      note: 'Lavori in due giorni',
      condizioni: 'Pagamento a 30 giorni',
      imponibile: 40556,
      imposta: 8922,
      totale: 49478,
      stato,
      statoAt: stato === 'BOZZA' ? null : new Date('2026-12-01T10:00:00Z'),
      schedaId: extra.schedaId ?? null,
      searchText: `${numero} ${(extra.cliente ?? 'condominio aurora').toLowerCase()} sostituzione funi`,
    },
  });
}

async function scheda(browser: Browser, matricola: string) {
  const reply = await browser.submit('/schede/nuova', '/schede', {
    data: '2026-12-01',
    indirizzo: 'Via Verdi 3, Milano',
    matricola,
  });
  assert.equal(reply.status, 303);
  return reply.location.split('/').pop()!;
}

describe('the offers in the API', () => {
  it('need the separate right; the cards need theirs; old keys keep only the cards', async () => {
    const azienda = await makeAzienda('Api Preventivi Diritti');
    await prisma.azienda.update({ where: { id: azienda.id }, data: { preventiviAttivi: true } });
    const { browser } = await signedIn('ADMIN', azienda.id);
    const soloSchede = await chiave(browser, azienda.id, null);
    const soloPreventivi = await chiave(browser, azienda.id, ['preventivi']);
    const r = await api('/api/v1/preventivi', soloSchede);
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { errore: 'ambito_mancante' });
    assert.equal((await api('/api/v1/schede', soloSchede)).status, 200);
    assert.equal((await api('/api/v1/schede', soloPreventivi)).status, 403);
    assert.equal((await api('/api/v1/preventivi', soloPreventivi)).status, 200);
    const righe = await prisma.chiaveApi.findMany({
      where: { aziendaId: azienda.id },
      orderBy: { createdAt: 'asc' },
    });
    assert.deepEqual(
      righe.map((k) => k.ambiti),
      [['schede'], ['preventivi']],
    );
    const log = await prisma.auditLog.findMany({
      where: { aziendaId: azienda.id, action: 'API_CHIAVE_CREATA' },
      orderBy: { at: 'asc' },
    });
    assert.deepEqual(
      log.map((l) => (l.meta as { ambiti: string[] }).ambiti),
      [['schede'], ['preventivi']],
    );
    const pagina = await browser.get(`/impostazioni/api?azienda=${azienda.id}`);
    assert.match(pagina.body, /name="ambiti" value="preventivi"/);
    // A forged right is refused, nothing is created.
    const falso = await browser.submit(
      `/impostazioni/api?azienda=${azienda.id}`,
      '/impostazioni/api',
      {
        azienda: azienda.id,
        nome: 'Falsa',
        ambiti: ['schede', 'fatture'],
      },
    );
    assert.equal(falso.status, 422);
    assert.equal(await prisma.chiaveApi.count({ where: { aziendaId: azienda.id } }), 2);
  });

  it('list only the sent and decided offers of the key company, by search and by card', async () => {
    const azienda = await makeAzienda('Api Preventivi Elenco');
    await prisma.azienda.update({ where: { id: azienda.id }, data: { preventiviAttivi: true } });
    const altra = await makeAzienda('Api Preventivi Altra');
    await prisma.azienda.update({ where: { id: altra.id }, data: { preventiviAttivi: true } });
    const { browser } = await signedIn('ADMIN', azienda.id);
    const k = await chiave(browser, azienda.id, ['schede', 'preventivi']);
    const schedaId = await scheda(browser, 'PRV-API-1');
    const bozza = await preventivo(azienda.id, 'BOZZA');
    const inviato = await preventivo(azienda.id, 'INVIATO', { schedaId });
    const accettato = await preventivo(azienda.id, 'ACCETTATO', { cliente: 'Condominio Borea' });
    const rifiutato = await preventivo(azienda.id, 'RIFIUTATO');
    const estraneo = await preventivo(altra.id, 'INVIATO');

    const elenco = (await (await api('/api/v1/preventivi', k)).json()) as {
      totale: number;
      pagina: number;
      pagine: number;
      preventivi: Array<{
        id: string;
        numero: number;
        stato: string;
        totale: number;
        scheda: string | null;
      }>;
    };
    const ids = elenco.preventivi.map((p) => p.id).sort();
    assert.deepEqual(ids, [inviato.id, accettato.id, rifiutato.id].sort());
    assert.ok(!ids.includes(bozza.id), 'never a draft');
    assert.ok(!ids.includes(estraneo.id), 'never another company');
    assert.equal(elenco.totale, 3);
    const riga = elenco.preventivi.find((p) => p.id === inviato.id)!;
    assert.deepEqual(
      { stato: riga.stato, totale: riga.totale, scheda: riga.scheda },
      { stato: 'INVIATO', totale: 49478, scheda: schedaId },
    );

    const perScheda = (await (await api(`/api/v1/preventivi?scheda=${schedaId}`, k)).json()) as {
      preventivi: Array<{ id: string }>;
    };
    assert.deepEqual(
      perScheda.preventivi.map((p) => p.id),
      [inviato.id],
    );
    const cercati = (await (await api('/api/v1/preventivi?q=borea', k)).json()) as {
      preventivi: Array<{ id: string }>;
    };
    assert.deepEqual(
      cercati.preventivi.map((p) => p.id),
      [accettato.id],
    );

    // A sheet in the bin is not shown anywhere in the API (the review of #570): not as the offer's sheet in the
    // list, and the filter by it finds nothing — like the detail.
    await prisma.scheda.update({ where: { id: schedaId }, data: { deletedAt: new Date() } });
    const cestino = (await (await api('/api/v1/preventivi', k)).json()) as {
      preventivi: Array<{ id: string; scheda: string | null }>;
    };
    assert.equal(cestino.preventivi.find((p) => p.id === inviato.id)?.scheda, null);
    const perCestino = (await (await api(`/api/v1/preventivi?scheda=${schedaId}`, k)).json()) as {
      totale: number;
      preventivi: Array<{ id: string }>;
    };
    assert.deepEqual([perCestino.totale, perCestino.preventivi], [0, []]);
  });

  it('give one offer with its lines as integers; draft, other company or deleted is not found', async () => {
    const azienda = await makeAzienda('Api Preventivi Dettaglio');
    await prisma.azienda.update({ where: { id: azienda.id }, data: { preventiviAttivi: true } });
    const altra = await makeAzienda('Api Preventivi Dettaglio Altra');
    await prisma.azienda.update({ where: { id: altra.id }, data: { preventiviAttivi: true } });
    const { browser } = await signedIn('ADMIN', azienda.id);
    const k = await chiave(browser, azienda.id, ['preventivi']);
    const schedaId = await scheda(browser, 'PRV-API-2');
    const p = await preventivo(azienda.id, 'ACCETTATO', { schedaId });
    const r = await api(`/api/v1/preventivi/${p.id}`, k);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const d = (await r.json()) as Record<string, unknown>;
    assert.deepEqual(d, {
      id: p.id,
      numero: p.numero,
      data: '2026-12-01',
      validitaGiorni: 30,
      stato: 'ACCETTATO',
      statoIl: '2026-12-01T10:00:00.000Z',
      aggiornatoIl: p.updatedAt.toISOString(),
      cliente: {
        nome: 'Condominio Aurora',
        indirizzo: 'Via Verdi 3, Milano',
        piva: '01234567890',
        email: 'amministrazione@aurora.it',
      },
      oggetto: 'Sostituzione funi',
      impianto: 'Via Verdi 3',
      scheda: { id: schedaId, matricola: 'PRV-API-2' },
      righe: RIGHE,
      note: 'Lavori in due giorni',
      condizioni: 'Pagamento a 30 giorni',
      imponibile: 40556,
      imposta: 8922,
      totale: 49478,
    });
    const bozza = await preventivo(azienda.id, 'BOZZA');
    assert.equal((await api(`/api/v1/preventivi/${bozza.id}`, k)).status, 404);
    const estraneo = await preventivo(altra.id, 'INVIATO');
    assert.equal((await api(`/api/v1/preventivi/${estraneo.id}`, k)).status, 404);
    await prisma.preventivo.delete({ where: { id: p.id } });
    assert.equal((await api(`/api/v1/preventivi/${p.id}`, k)).status, 404);
  });

  it('a company without offers has none in the API', async () => {
    const azienda = await makeAzienda('Api Preventivi Spenti');
    await prisma.azienda.update({ where: { id: azienda.id }, data: { preventiviAttivi: true } });
    const { browser } = await signedIn('ADMIN', azienda.id);
    const k = await chiave(browser, azienda.id, ['preventivi']);
    const p = await preventivo(azienda.id, 'INVIATO');
    await prisma.azienda.update({ where: { id: azienda.id }, data: { preventiviAttivi: false } });
    assert.equal((await api('/api/v1/preventivi', k)).status, 404);
    assert.equal((await api(`/api/v1/preventivi/${p.id}`, k)).status, 404);
  });
});

describe('a new survey from the gestionale', () => {
  it('fills the matricola and the address, saves nothing', async () => {
    const azienda = await makeAzienda('Nuovo Rilievo Da Gestionale');
    const { browser } = await signedIn('TECNICO', azienda.id);
    const prima = await prisma.scheda.count({ where: { aziendaId: azienda.id } });
    const r = await browser.get(
      `/schede/nuova?matricola=${encodeURIComponent(' MI-123/4 ')}&indirizzo=${encodeURIComponent('Via Roma 1, Milano')}`,
    );
    assert.equal(r.status, 200);
    assert.match(r.body, /name="matricola"[^>]*value="MI-123\/4"/);
    assert.match(r.body, /name="indirizzo"[^>]*value="Via Roma 1, Milano"/);
    assert.equal(await prisma.scheda.count({ where: { aziendaId: azienda.id } }), prima);
    // Too long or with control characters: cut and cleaned, never an error page.
    const lungo = await browser.get(`/schede/nuova?matricola=${'X'.repeat(80)}&indirizzo=a%0Ab`);
    assert.equal(lungo.status, 200);
    assert.match(lungo.body, new RegExp(`name="matricola"[^>]*value="${'X'.repeat(40)}"`));
    assert.match(lungo.body, /name="indirizzo"[^>]*value="a b"/);
  });

  it('fills the technical data too (path A of stage 3), only well-formed numbers', async () => {
    const azienda = await makeAzienda('Nuovo Rilievo Dati Tecnici');
    const { browser } = await signedIn('TECNICO', azienda.id);
    const r = await browser.get(
      '/schede/nuova?matricola=MI-9&marca=%20Otis%20&portataKg=630&capienzaPersone=8&fermate=6&annoInstallazione=1998',
    );
    assert.equal(r.status, 200);
    assert.match(r.body, /name="marca"[^>]*value="Otis"/);
    assert.match(r.body, /name="portataKg"[^>]*value="630"/);
    assert.match(r.body, /name="capienzaPersone"[^>]*value="8"/);
    assert.match(r.body, /name="fermate"[^>]*value="6"/);
    assert.match(r.body, /name="annoInstallazione"[^>]*value="1998"/);
    // Not a whole number: left empty, never an error page; the form checks everything again on save.
    const storti = await browser.get(
      '/schede/nuova?portataKg=6%2C5&fermate=-2&annoInstallazione=19x8',
    );
    assert.equal(storti.status, 200);
    for (const campo of ['portataKg', 'fermate', 'annoInstallazione'])
      assert.doesNotMatch(storti.body, new RegExp(`name="${campo}"[^>]*value="[^"]+"`), campo);
  });
});
