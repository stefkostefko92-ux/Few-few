// The intervention report in a real browser ("Rapporto di intervento", the owner, 30 November 2026): the
// side bar with its groups, a new report — the call, the rows of work part by part, the outcome — saved as a
// draft (no signature there), then "Firma e conferma": the final report read-only with its fingerprint, two
// signatures drawn with the mouse under it — then no "Modifica" any more, the seal verified, only the PDF
// and the email. On a phone the bar opens from ☰ over the page and Esc closes it, focus back on ☰. axe on
// every page of it.
import { join } from 'node:path';
import { audit, fail, tick } from './helpers.mjs';

/**
 * A signature drawn with the mouse in the pad — centred on screen, clear of the sticky save bar. Each pad
 * gets its own curve: the same strokes in both pads are refused (the customer did not sign).
 */
async function sign(page, index) {
  // Randomness on every point too: a signature already on another sheet (an earlier run on the same
  // database) is refused, and the pad keeps whole units — a small random wave alone repeats soon.
  const wave = 0.3 - index * 0.12 - Math.random() * 0.05;
  const jitter = () => (Math.random() - 0.5) * 0.06;
  const pad = page.locator('[data-firma-canvas]').nth(index);
  await pad.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = await pad.boundingBox();
  await page.mouse.move(box.x + box.width * (0.1 + jitter()), box.y + box.height * 0.6);
  await page.mouse.down();
  for (let s = 1; s <= 16; s += 1)
    await page.mouse.move(
      box.x + box.width * (0.1 + s * 0.045),
      box.y + box.height * (0.6 - wave * Math.sin(s / 2) + jitter()),
    );
  await page.mouse.up();
  const value = await page.locator('[data-firma-input]').nth(index).inputValue();
  if (!/^\{"s":\[\[\d/.test(value)) fail(`intervento: signature ${index} not recorded`);
}

export async function checkInterventi(page, { base, shots, scheme, aziendaName }) {
  // The bar: five groups for the MASTER (Master apart from the company's Amministrazione), the current
  // page marked.
  await page.goto(`${base}/interventi`);
  const groups = await page.locator('.sidenav__group').allTextContents();
  if (groups.join('|') !== 'Impianti|Calcoli|Documenti|Amministrazione|Master')
    fail(`${scheme}: side bar groups ${groups.join('|')}`);
  if (!(await page.locator('.sidenav a[aria-current="page"][href="/interventi"]').count()))
    fail(`${scheme}: "Interventi" not marked in the bar`);
  await audit(page, `${scheme} interventi`);

  await page.goto(`${base}/interventi/nuovo`);
  const azienda = page.locator('#f-azienda');
  if (await azienda.count()) await azienda.selectOption({ label: aziendaName });
  await page.fill('#f-oraArrivo', '08:30');
  await page.fill('#f-oraFine', '10:15');
  await page.fill('#f-tecnici', 'Mario Rossi');
  await page.fill('#f-indirizzo', 'Via Roma 12');
  await page.fill('#f-citta', 'Milano');
  await page.fill('#f-matricola', 'MI 4521');
  await page.selectOption('#f-motivo', 'guasto');
  await page.selectOption('#f-trovato', 'fermo');
  await page.fill('#f-segnalazione', 'La porta al piano 3 non chiude.');
  await page.selectOption('#f-l-0-parte', 'portePiano');
  await page.selectOption('#f-l-0-azione', 'regolazione');
  await page.fill('#f-l-0-descrizione', 'Serratura del piano 3');
  await page.selectOption('#f-l-1-parte', 'bottoniere');
  await page.selectOption('#f-l-1-azione', 'sostituzione');
  await page.fill('#f-l-1-descrizione', 'Pulsante di piano');
  await page.fill('#f-l-1-quantita', '1');
  await page.selectOption('#f-esito', 'servizio');
  await tick(page, 'prove', 'si');
  await page.fill('#f-oreTecnico', '1,5');
  await page.fill('#f-oreTotali', '3');
  if (await page.locator('[data-firma-canvas]').count())
    fail(`${scheme}: the draft form offers a signature pad`);
  await audit(page, `${scheme} intervento form`);
  await page.screenshot({ path: join(shots, `${scheme}-intervento-form.png`), fullPage: true });
  await page.click('.actions button[type=submit]');
  await page.waitForURL(/\/interventi\/[a-z0-9]+$/);
  const url = page.url();
  if ((await page.locator('.rapporto__tabella tbody tr').count()) !== 2)
    fail(`${scheme}: the report does not show the two rows of work`);
  await audit(page, `${scheme} intervento draft`);

  // "Firma e conferma": the sheet read-only, its fingerprint, the two pads under it.
  await page.click('.intervento-conferma a[href$="/firma"]');
  await page.waitForURL(`${url}/firma`);
  const impronta = (await page.locator('.intervento-impronta .impronta').textContent())?.trim();
  if (!/^([0-9A-F]{4} ){15}[0-9A-F]{4}$/.test(impronta ?? ''))
    fail(`${scheme}: no fingerprint on the signing page (${impronta})`);
  if (!(await page.locator('.rapporto__tabella tbody tr').count()))
    fail(`${scheme}: the signing page does not show the report`);
  if ((await page.inputValue('#f-firmaTecnicoNome')) === '')
    fail(`${scheme}: the technician's name is not filled in`);
  await sign(page, 0);
  await sign(page, 1);
  // "Cancella" empties a pad; the signature is drawn again.
  await page.locator('[data-firma-clear]').first().click();
  if (await page.locator('[data-firma-input]').first().inputValue())
    fail(`${scheme}: "Cancella" left the signature`);
  await sign(page, 0);
  await page.fill('#f-firmaTecnicoNome', 'Mario Rossi');
  await page.fill('#f-firmaClienteNome', 'Anna Bianchi');
  await audit(page, `${scheme} intervento firma`);
  await page.screenshot({ path: join(shots, `${scheme}-intervento-firma.png`), fullPage: true });
  await page.click('.intervento-firma .actions button[type=submit]');
  await page.waitForURL(url);
  if ((await page.locator('.rapporto__firma path').count()) !== 2)
    fail(`${scheme}: the report does not show both signatures`);
  const stampata = (await page.locator('.rapporto__impronta .impronta').textContent())?.trim();
  if (stampata !== impronta) fail(`${scheme}: the sheet shows another fingerprint (${stampata})`);
  if (await page.locator(`a[href$="/modifica"]`).count())
    fail(`${scheme}: "Modifica" still offered after the confirmation`);
  if (!(await page.locator('.intervento-email').isVisible()))
    fail(`${scheme}: no email form on the confirmed sheet`);
  const pdf = await page.request.get(`${url}/pdf`);
  const bytes = await pdf.body();
  if (pdf.status() !== 200 || bytes.subarray(0, 5).toString() !== '%PDF-')
    fail(`${scheme}: intervention PDF`);
  const edit = await page.request.get(`${url}/modifica`, { maxRedirects: 0 });
  if (edit.status() !== 303)
    fail(`${scheme}: the confirmed sheet opens for editing (${edit.status()})`);
  await audit(page, `${scheme} intervento confirmed`);
  await page.screenshot({ path: join(shots, `${scheme}-intervento.png`), fullPage: true });
}

/**
 * On a phone: "Menu" in the bottom bar (☰ on top only where the bar gives way to "Salva") opens the side
 * bar over the page, Esc closes it and gives the focus back to the opener.
 */
export async function checkPhoneMenu(mobile, { base, scheme }) {
  await mobile.goto(`${base}/interventi`);
  const bar = mobile.locator('#sidenav');
  if (await bar.isVisible()) fail(`${scheme} mobile: the side bar is open before "Menu"`);
  const opener = mobile.locator('[data-nav-open]:visible').first();
  if ((await opener.getAttribute('class'))?.includes('rapida__voce') !== true)
    fail(`${scheme} mobile: the side bar does not open from the bottom bar`);
  await opener.click();
  await mobile.waitForTimeout(250);
  if (!(await bar.isVisible())) fail(`${scheme} mobile: "Menu" does not open the side bar`);
  if ((await opener.getAttribute('aria-expanded')) !== 'true')
    fail(`${scheme} mobile: "Menu" does not say it is open`);
  await audit(mobile, `${scheme} mobile menu`);
  await mobile.keyboard.press('Escape');
  await mobile.waitForTimeout(250);
  if (await bar.isVisible()) fail(`${scheme} mobile: Esc does not close the side bar`);
  const focused = await mobile.evaluate(() =>
    document.activeElement?.hasAttribute('data-nav-open'),
  );
  if (!focused) fail(`${scheme} mobile: focus not back on "Menu" after Esc`);
}
