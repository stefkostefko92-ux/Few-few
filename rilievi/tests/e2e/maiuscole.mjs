// "Scrivi tutto in maiuscolo" and the note on a text cut to the room of an order-module field (the owner,
// 16 December 2026; src/schede/maiuscole.ts, public/js/maiuscole.js, src/ordini/collegati.ts `tagliatiDi`,
// public/js/taglio.js). With the tick, what is typed turns into capitals as it is typed — accents too — and the
// server saves it so; an e-mail address stays as typed. "Tipo argano esistente" (120 characters) follows into
// the MoviLift "Argano" field, which has room for 11: the page says so under the field, with the whole text,
// live and again when the saved sheet is opened (from the server, also without JavaScript); typing in the
// field takes it over and the note goes. Taking the tick away keeps what is written.
import { audit, fail, tick } from './helpers.mjs';

const ARGANO = 'sassi mf48 2:1 con encoder';
const INTERO = 'SASSI MF48 2:1 CON ENCODER';

export async function checkMaiuscole(context, { base, aziendaName, scheme }) {
  const page = await context.newPage();
  page.on('pageerror', (error) => fail(`${scheme} maiuscole: page error ${error.message}`));
  try {
    await page.goto(`${base}/schede/nuova`);
    await page.selectOption('#f-azienda', { label: aziendaName });
    if (await page.isChecked('#f-maiuscole')) fail(`${scheme} maiuscole: the tick comes ticked`);
    // Written before the tick: it turns into capitals when the tick is put.
    await page.fill('#f-parcheggio', 'cortile interno');
    await page.locator('label:has(#f-maiuscole)').click();
    if ((await page.inputValue('#f-parcheggio')) !== 'CORTILE INTERNO')
      fail(`${scheme} maiuscole: the text already written did not turn into capitals`);
    await page.locator('#f-indirizzo').pressSequentially('via roma 1, milano — più su');
    if ((await page.inputValue('#f-indirizzo')) !== 'VIA ROMA 1, MILANO — PIÙ SU')
      fail(`${scheme} maiuscole: typed "${await page.inputValue('#f-indirizzo')}"`);

    await tick(page, 'quadroMarca', 'MOVILIFT');
    await tick(page, 'quadroOrdine', 'si');
    await tick(page, 'arganoPreventivo', 'no');
    await page.locator('#f-arganoTipo').pressSequentially(ARGANO);
    const argano = page.locator('#f-om-argano');
    const maxArgano = await argano.evaluate((el) => el.maxLength);
    const inizio = (await argano.inputValue()).trim();
    if (!inizio || inizio.length > maxArgano || !INTERO.startsWith(inizio) || inizio === INTERO)
      fail(`${scheme} maiuscole: MoviLift argano is "${inizio}" (room ${maxArgano})`);
    const nota = page.locator('[data-taglio="om-argano"]');
    if (!(await nota.count())) fail(`${scheme} maiuscole: no note under the cut argano`);
    else {
      const testo = (await nota.textContent()) ?? '';
      if (!testo.includes(INTERO) || !testo.includes(String(maxArgano)))
        fail(`${scheme} maiuscole: the note says "${testo.slice(0, 120)}"`);
      const descritto = (await argano.getAttribute('aria-describedby')) ?? '';
      if (!descritto.split(' ').includes(await nota.getAttribute('id')))
        fail(`${scheme} maiuscole: the cut field is not described by its note`);
    }
    // An e-mail address is never touched.
    await page.fill('#f-om-email', '');
    await page.locator('#f-om-email').pressSequentially('ufficio@example.it');
    if ((await page.inputValue('#f-om-email')) !== 'ufficio@example.it')
      fail(`${scheme} maiuscole: the e-mail became "${await page.inputValue('#f-om-email')}"`);
    await audit(page, `${scheme} maiuscole`);

    // Linked data that disagree ask for a confirmation first (collegati.mjs) — not expected here, handled anyway.
    await Promise.all([
      page.waitForResponse((reply) => reply.request().method() === 'POST'),
      page.click('.actions button[type=submit]'),
    ]);
    await page.waitForLoadState('load');
    if (await page.locator('#confirm-summary').count())
      await page.click('.actions button[name="conferma"]');
    await page.waitForURL(/\/schede\/[a-z0-9]+$/);
    const sheetUrl = page.url();
    const main = (await page.textContent('main')) ?? '';
    for (const text of ['VIA ROMA 1, MILANO — PIÙ SU', INTERO, 'CORTILE INTERNO'])
      if (!main.includes(text)) fail(`${scheme} maiuscole: the saved sheet lacks "${text}"`);

    // Opened again: the tick stays, and the server writes the note — also for a reader without JavaScript.
    await page.goto(`${sheetUrl}/modifica`);
    if (!(await page.isChecked('#f-maiuscole'))) fail(`${scheme} maiuscole: the tick was not kept`);
    if ((await page.locator('[data-taglio="om-argano"]').count()) !== 1)
      fail(`${scheme} maiuscole: no note on the sheet opened again`);
    const html = await (await page.request.get(`${sheetUrl}/modifica`)).text();
    if (!html.includes('id="taglio-f-om-argano"'))
      fail(`${scheme} maiuscole: the server does not write the note`);
    // Who types in the field takes it over: the note goes.
    await page.fill('#f-om-argano', '');
    await page.locator('#f-om-argano').pressSequentially('mf48');
    if (await page.locator('[data-taglio="om-argano"]').count())
      fail(`${scheme} maiuscole: the note stays after typing in the field`);

    // Without the tick, what is written stays, and what is typed now is as typed.
    await page.locator('label:has(#f-maiuscole)').click();
    if ((await page.inputValue('#f-indirizzo')) !== 'VIA ROMA 1, MILANO — PIÙ SU')
      fail(`${scheme} maiuscole: taking the tick away changed the address`);
    await page.fill('#f-parcheggio', 'cortile');
    await page.locator('#f-parcheggio').pressSequentially(' interno');
    if ((await page.inputValue('#f-parcheggio')) !== 'cortile interno')
      fail(`${scheme} maiuscole: without the tick the text still turns into capitals`);
  } finally {
    await page.close();
  }
}
