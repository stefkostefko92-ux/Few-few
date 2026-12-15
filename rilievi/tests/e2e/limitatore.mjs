// The overspeed governor calculation in a real browser — made again from the sheet «Limitatore» of RT-E MOD 10411-1
// vers. 1.36 and the note «Paracadute e intervento limitatore in base al collaudo» (the owner, 30 November 2026):
// the button on the scheda, the year, the speed and the safety gear, then the governor and its rope (axe; aligned
// at 360 and 1280 px); the fields of "altro" show only for "altro" (limitatore.js); a governor and a rope of the
// tables saved, the V1 to set and the rope checked; no horizontal scroll on a phone, the PDF. Then the page in the
// menu: the number of the lift leads straight to this calculation.
import { join } from 'node:path';
import { aligned, audit, fail } from './helpers.mjs';

export async function checkLimitatore(page, { shots, scheme, sheetUrl }) {
  const name = `${scheme} calcolo limitatore`;
  const { origin, pathname: sheetPath } = new URL(sheetUrl);
  await page.goto(sheetUrl);
  await page.click(`a[href="${sheetPath}/calcolo-limitatore"]`);
  await page.waitForURL(/\/calcolo-limitatore$/);
  // Three fields and two choices visible; the six fields of "altro" hidden until chosen.
  const visibili = await page
    .locator('form.form .input:visible, form.form .select:visible')
    .count();
  if (visibili !== 5) fail(`${name}: ${visibili} visible fields instead of 5`);
  await page.selectOption('#f-limitatore', 'altro');
  if (!(await page.locator('#f-limForza').isVisible()))
    fail(`${name}: the force of "altro" does not show`);
  if (await page.locator('#f-funeCarico').isVisible())
    fail(`${name}: the rope of "altro" shows without being chosen`);
  await audit(page, `${name} form`);
  const viewport = page.viewportSize();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: viewport.height });
    await aligned(page, `${name} form @${width}px`);
  }
  await page.setViewportSize(viewport);
  await page.fill('#f-anno', '1990');
  await page.fill('#f-vn', '1,2');
  await page.selectOption('#f-tipo', 'progressivo');
  await page.selectOption('#f-limitatore', 'pfb-lk-250');
  if (await page.locator('#f-limForza').isVisible())
    fail(`${name}: the force of "altro" still shows with a governor of the table`);
  await page.selectOption('#f-fune', 'donati-8');
  await page.click('form.form button[type=submit]');
  await page.waitForURL(/\/calcolo-limitatore#risultati$/);
  if (await page.locator('#error-summary').count()) fail(`${name}: the form was refused`);
  const esito = async (key) =>
    ((await page.textContent(`[data-esito="${key}"]`)) ?? '')
      .replace(/ /g, ' ')
      .replace(/⁠/g, '')
      .trim();
  const attesi = {
    norma: 'D.M. 9 dicembre 1987, n. 587',
    v1: 'da 1,38 a 1,51 m/s',
    max: 'sotto 1,51042 m/s (1,25·(Vn + 0,25)/Vn, escluso)',
    contatto: 'Prima di V1 (UNI EN 81-20:2020, punto 5.6.2.2.1.6)',
    limiti: 'D.M. 587/1987, all. I, punto 9.9.1',
    coefficiente: '18,7 — OK',
    rapporto: '31,25 (Dmin = 30·d = 240 mm) — OK',
  };
  for (const [key, atteso] of Object.entries(attesi)) {
    const valore = await esito(key);
    if (valore !== atteso) fail(`${name}: ${key} is "${valore}", not "${atteso}"`);
  }
  await audit(page, `${name} result`);
  await page.screenshot({ path: join(shots, `${scheme}-calcolo-limitatore.png`), fullPage: true });
  await page.setViewportSize({ width: 320, height: viewport.height });
  const largo = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  if (largo) fail(`${name}: horizontal scroll at 320 px`);
  await page.setViewportSize(viewport);
  const pdf = await page.request.get(`${origin}${sheetPath}/calcolo-limitatore.pdf`);
  if (pdf.status() !== 200 || pdf.headers()['content-type'] !== 'application/pdf')
    fail(`${name}: the PDF answers ${pdf.status()}`);

  const head = (await page.textContent('.page-head__sub strong')).replace(/\u00a0/g, ' ');
  const numero = /N° impianto (\d+)/.exec(head)?.[1];
  if (!numero) return fail(`${name}: no lift number in the head (${head})`);
  await page.goto(`${origin}/calcolo-limitatore`);
  if (!(await page.locator('a[href="/calcolo-limitatore"][aria-current="page"]').count()))
    fail(`${name}: the page is not the current item of the menu`);
  await audit(page, `${name} list`);
  await page.fill('#f-cerca', numero);
  await page.click('main form[role=search] button');
  await page.waitForURL(new RegExp(`${sheetPath}/calcolo-limitatore$`));
}
