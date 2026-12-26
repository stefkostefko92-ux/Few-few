import { expect, test } from '@playwright/test';
import { cookieLogin, newStaff } from './support/world.js';

/**
 * Мастър панелът (docs/specs/platform-settings.md, AC-PS-15): видим само за платформения
 * администратор; ключът на Brevo е само за запис („Impostata“ + източник, никога стойността);
 * тестовото писмо отива до влезлия човек (фалшивият Brevo на e2e сървъра). Администраторът на
 * клиент не вижда раздела.
 */

const BREVO_KEY = `xkeysib-${'e2'.repeat(32)}-${'Qq'.repeat(8)}`;

test('мастър панел: имейл (Brevo) — запис, „Impostata“, тестово писмо; клиентът не вижда раздела', async ({
  page,
  context,
  browser,
}) => {
  const master = await newStaff('PLATFORM_ADMIN', 'Master E2E');
  await cookieLogin(context, master);
  await page.goto('/admin.html#platform');

  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Pannello master' })).toBeVisible();
  const email = page.getByRole('region', { name: 'Email (Brevo)' });
  await expect(email.getByText('Non impostata')).toBeVisible();
  // Нищо служебно като текст в страницата (напр. „null“ от празен възел).
  await expect(page.locator('#view')).not.toContainText(/\bnull\b/);

  await email.getByLabel('Chiave API Brevo').fill(BREVO_KEY);
  await email.getByLabel('Email del mittente').fill('assistenza@example.test');
  await email.getByLabel('Nome del mittente').fill('Assistenza tecnica');
  await email.getByLabel('Invio email attivo').check();
  await email.getByRole('button', { name: 'Salva' }).click();
  await expect(email.getByText('Impostata')).toBeVisible();
  // Ключът никога не се връща в страницата.
  await expect(email.getByLabel('Chiave API Brevo')).toHaveValue('');
  expect(await page.content()).not.toContain(BREVO_KEY);

  await email.getByRole('button', { name: 'Invia email di prova' }).click();
  await expect(email.getByRole('status')).toContainText('Email di prova inviata');

  // Администраторът на клиент: разделът го няма, адресът му връща към достъпен раздел.
  const tenantCtx = await browser.newContext({ locale: 'it-IT' });
  try {
    await cookieLogin(tenantCtx, await newStaff('TENANT_ADMIN', 'Ada Tenant'));
    const tp = await tenantCtx.newPage();
    await tp.goto('/admin.html#platform');
    await expect(tp.getByRole('navigation').getByRole('link', { name: 'Utenti' })).toBeVisible();
    await expect(tp.getByRole('link', { name: 'Pannello master' })).toHaveCount(0);
  } finally {
    await tenantCtx.close();
  }
});
