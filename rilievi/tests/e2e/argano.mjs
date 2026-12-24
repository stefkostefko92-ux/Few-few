// The machine calculation of a scheda in a real browser (the owner, 31 October 2026 — from the RT-E MOD
// workbook): the button on the scheda, the form (axe; its rows aligned at 360, 768 and 1280 px), the
// first case of the workbook typed in and saved, the results by section with OK/NO, the PDF. axe on the
// form and on the results. The rope (argano.js): the card under the choice follows it, the fields typed by
// hand show only for "Altra fune" and "Altra misura". The sheet "Dati per RT" and the wrap angle
// (avvolgimento.js): D1 and D2 follow the survey while untouched, A and the calata give 169,70° live and make
// the angle read-only, a pulley under 40 × the rope says so, the quotes show only for the machine on top.
// Then the page in the menu: the number of the lift leads straight to this calculation, and a lift without
// a scheda gets its own calculation — saved, drawn, deleted.
import { join } from 'node:path';
import { aligned, audit, fail } from './helpers.mjs';

const NUMERI = {
  portata: '480',
  massaCabina: '600',
  massaContrappeso: '840',
  velocita: '1',
  corsa: '20',
  giriMotore: '1400',
  rapportoB: '50',
  diametroPuleggia: '500',
  angoloGola: '40',
  angoloAvvolgimento: '180',
  funiNumero: '4',
  massaCavo: '0,45',
};

const SCELTE = {
  sospensione: '1:1',
  macchina: 'alto',
  azionamento: '2V',
  rapportoA: '1',
  gola: 'cuneo',
  fune: 'telcal-10-114',
  compensazione: 'nessuna',
  numeroCavi: '2',
};

/** The card of the chosen rope and the fields typed by hand follow the choices, before anything is sent. */
async function checkRopeChoice(page, name) {
  const visible = (selector) => page.locator(selector).isVisible();
  await page.selectOption('#f-fune', 'donati-12-152');
  if ((await page.textContent('[data-dato="sezione"]')) !== '52,6 mm²')
    fail(`${name}: the card does not show the rope just chosen`);
  if (await visible('#f-altroD')) fail(`${name}: the fields of another rope show for a table rope`);
  await page.selectOption('#f-fune', 'altro');
  if (!(await visible('#f-altroClasse')) || (await visible('[data-scheda-fune]')))
    fail(`${name}: "Altra fune" does not swap the card for the fields typed by hand`);
  await page.selectOption('#f-compensazione', 'catene');
  if (await visible('#f-compAltroD'))
    fail(`${name}: compensation by hand shown before "Altra misura"`);
  await page.selectOption('#f-compMisura', 'altro');
  if (!(await visible('#f-compAltroMassa'))) fail(`${name}: "Altra misura" shows no fields`);
}

// The drawing of the quotes (views/argano/_avvolgimento.ejs): painted on the canvas, and the field in focus lights
// up its measure — the picture changes when A gets the focus and goes back when the focus leaves the form.
async function checkSchema(page, name) {
  const canvas = page.locator('.avvolgimento__schema canvas');
  const url = () => canvas.evaluate((c) => c.toDataURL());
  // The pixels with ink: the canvas has no background, everything drawn is opaque.
  const inchiostro = () => {
    const c = document.querySelector('.avvolgimento__schema canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  };
  try {
    await page.waitForFunction(inchiostro, null, { timeout: 5000 });
  } catch {
    return fail(`${name}: the drawing of the quotes is not painted`);
  }
  const n = await page.evaluate(inchiostro);
  if (n < 2000) fail(`${name}: the drawing of the quotes is almost empty (${n} pixels)`);
  if (!(await page.locator('[data-avv-guida]').isVisible()))
    fail(`${name}: the line under the drawing does not say that the field lights up its measure`);
  const prima = await url();
  await page.focus('#f-avvolgimentoA');
  const cambiato = (url) =>
    page.waitForFunction(
      (vecchio) => document.querySelector('.avvolgimento__schema canvas').toDataURL() !== vecchio,
      url,
      { timeout: 5000 },
    );
  try {
    await cambiato(prima);
  } catch {
    fail(`${name}: the drawing does not light up A when its field has the focus`);
  }
  const acceso = await url();
  await page.locator('#f-avvolgimentoA').blur();
  try {
    await cambiato(acceso);
  } catch {
    fail(`${name}: the drawing stays lit after the focus left the form`);
  }
}

/** The wrap angle from the quotes, worked out by the server while typed (A 1042, calata 710, D1 520, D2 450). */
export async function checkAvvolgimento(page, name) {
  const angolo = page.locator('#f-angoloAvvolgimento');
  await page.selectOption('#f-macchina', 'basso');
  if (await page.locator('#f-avvolgimentoA').isVisible())
    fail(`${name}: the quotes show with the machine room below`);
  await page.selectOption('#f-macchina', 'alto');
  await checkSchema(page, name);
  await page.fill('#f-angoloAvvolgimento', '175');
  // The new machine follows the survey while nobody wrote in it.
  await page.fill('#f-diametroPuleggiaRilevato', '520');
  await page.fill('#f-diametroRinvio', '450');
  if ((await page.inputValue('#f-diametroPuleggia')) !== '520')
    fail(`${name}: D1 does not follow the surveyed traction pulley`);
  if ((await page.inputValue('#f-avvolgimentoD2')) !== '450')
    fail(`${name}: D2 does not follow the surveyed deflection pulley`);
  await page.fill('#f-avvolgimentoA', '1042');
  await page.fill('#f-avvolgimentoCalata', '710');
  try {
    await page.waitForFunction(
      () => document.getElementById('f-angoloAvvolgimento').value === '169,7',
      null,
      { timeout: 5000 },
    );
  } catch {
    fail(`${name}: the angle from the quotes is not 169,7 (${await angolo.inputValue()})`);
  }
  if (!(await angolo.evaluate((el) => el.readOnly)))
    fail(`${name}: the computed angle can be typed over`);
  const righe = await page.textContent('[data-avv-righe]');
  if (!righe.includes('169,70 °') || !righe.includes('225 mm'))
    fail(`${name}: the result of the quotes is not shown (${righe})`);
  // A pulley under 40 × the rope: 13 mm wants 520 mm, the deflection pulley is 450.
  await page.fill('#f-funiDiametro', '13');
  try {
    await page.waitForSelector('[data-avv-avvisi] .avviso-puleggia', { timeout: 5000 });
  } catch {
    fail(`${name}: no warning for a deflection pulley under 40 × the rope`);
  }
  const avvisi = await page.locator('[data-avv-avvisi] .avviso-puleggia').allTextContents();
  if (avvisi.length !== 1 || !avvisi[0].includes('D2 = 450 mm'))
    fail(`${name}: the warnings are ${JSON.stringify(avvisi)}`);
  await audit(page, `${name} wrap angle`);
  // Without the quotes the angle is typed by hand again, as it was.
  await page.fill('#f-avvolgimentoA', '');
  await page.fill('#f-avvolgimentoCalata', '');
  try {
    await page.waitForFunction(
      () => !document.getElementById('f-angoloAvvolgimento').readOnly,
      null,
      {
        timeout: 5000,
      },
    );
  } catch {
    fail(`${name}: the angle stays read-only without the quotes`);
  }
  if ((await angolo.inputValue()) !== '175') fail(`${name}: the angle typed by hand is lost`);
  await page.fill('#f-funiDiametro', '');
}

async function fillCase(page) {
  for (const [key, value] of Object.entries(NUMERI)) await page.fill(`#f-${key}`, value);
  for (const [key, value] of Object.entries(SCELTE)) await page.selectOption(`#f-${key}`, value);
  await page.locator('#f-funiSostituzione').evaluate((input) => {
    if (!input.checked) input.click();
  });
}

export async function checkArgano(page, { shots, scheme, sheetUrl, aziendaId }) {
  const name = `${scheme} calcolo argano`;
  const sheetPath = new URL(sheetUrl).pathname;
  await page.goto(sheetUrl);
  await page.click(`a[href="${sheetPath}/calcolo-argano"]`);
  await page.waitForURL(/\/calcolo-argano$/);
  await audit(page, `${name} form`);
  // The form on a phone, a tablet and a desktop: every row of fields on one line.
  const viewport = page.viewportSize();
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: viewport.height });
    await aligned(page, `${name} form @${width}px`);
  }
  await page.setViewportSize(viewport);
  await checkRopeChoice(page, name);
  await checkAvvolgimento(page, name);
  await fillCase(page);
  await page.click('form.form button[type=submit]');
  await page.waitForURL(/\/calcolo-argano#risultati$/);
  if (await page.locator('#error-summary').count()) fail(`${name}: the form was refused`);
  const sezioni = await page.locator('.argano__sezione').count();
  if (sezioni !== 6) fail(`${name}: ${sezioni} result sections instead of 6`);
  const testo = await page.textContent('#risultati');
  // The first case of the workbook: 0,733 m/s (shown as 0,73) from 1400 rpm, 1:50, Ø 500; traction 2,223 ≤ 2,286.
  for (const atteso of ['0,73 m/s', '2,223', '2,286', 'aderenza nei due casi', '2 × 0,45 kg/m'])
    if (!testo.includes(atteso)) fail(`${name}: "${atteso}" missing from the results`);
  await audit(page, `${name} results`);
  await page.screenshot({ path: join(shots, `${scheme}-calcolo-argano.png`), fullPage: true });
  const pdf = await page.request.get(`${new URL(sheetUrl).origin}${sheetPath}/calcolo-argano.pdf`);
  if (pdf.status() !== 200 || pdf.headers()['content-type'] !== 'application/pdf')
    fail(`${name}: the PDF answers ${pdf.status()}`);
  await checkMenuPage(page, { name, sheetPath, aziendaId, origin: new URL(sheetUrl).origin });
}

async function checkMenuPage(page, { name, sheetPath, aziendaId, origin }) {
  const head = (await page.textContent('.page-head__sub strong')).replace(/\u00a0/g, ' ');
  const numero = /N° impianto (\d+)/.exec(head)?.[1];
  if (!numero) return fail(`${name}: no lift number in the head (${head})`);
  await page.goto(`${origin}/calcolo-argano`);
  if (!(await page.locator('a[href="/calcolo-argano"][aria-current="page"]').count()))
    fail(`${name}: the calculation page is not the current item of the menu`);
  await audit(page, `${name} list`);
  await page.fill('#f-cerca', numero);
  await page.click('main form[role=search] button');
  await page.waitForURL(new RegExp(`${sheetPath}/calcolo-argano$`));

  await page.goto(`${origin}/calcolo-argano/nuovo`);
  if (await page.locator('#f-azienda').count()) await page.selectOption('#f-azienda', aziendaId);
  const matricola = `09${String(Date.now()).slice(-7)}`;
  await page.fill('#f-indirizzo', 'Via Senza Scheda 1, 20121 Milano (MI)');
  await page.fill('#f-matricola', matricola);
  await fillCase(page);
  await audit(page, `${name} without scheda form`);
  const viewport = page.viewportSize();
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: viewport.height });
    await aligned(page, `${name} without scheda form @${width}px`);
  }
  await page.setViewportSize(viewport);
  await page.click('form.form button[type=submit]');
  await page.waitForURL(/\/calcolo-argano\/[a-z0-9]+#risultati$/);
  if (await page.locator('#error-summary').count())
    fail(`${name}: the free calculation was refused`);
  const sezioni = await page.locator('.argano__sezione').count();
  if (sezioni !== 6) fail(`${name}: ${sezioni} result sections without a scheda instead of 6`);
  const pagina = new URL(page.url()).pathname;
  const pdf = await page.request.get(`${origin}${pagina}/pdf`);
  if (pdf.status() !== 200) fail(`${name}: the PDF without a scheda answers ${pdf.status()}`);

  await page.goto(`${origin}/calcolo-argano?q=${matricola}`);
  if (!(await page.locator(`#h-liberi ~ ul a[href="${pagina}"]`).count()))
    fail(`${name}: the search does not find the calculation without a scheda`);
  await audit(page, `${name} search`);
  await page.goto(`${origin}${pagina}`);
  await page.locator('details.danger-zone summary').click();
  await page.click('details.danger-zone button[type=submit]');
  await page.waitForURL(/\/calcolo-argano$/);
  if ((await page.request.get(`${origin}${pagina}`)).status() !== 404)
    fail(`${name}: the deleted calculation is still there`);
}
