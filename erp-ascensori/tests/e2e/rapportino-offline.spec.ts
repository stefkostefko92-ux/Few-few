// Рапорт без покритие (docs/spec/rapportino-offline.md, критерий 3): мрежата
// се изключва НАИСТИНА (`setOffline`), рапортът и подписът остават на
// телефона и тръгват сами, когато мрежата се върне — един рапорт, подписан.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, firmaSu, UTENTI, unico } from "./_aiuto";

test("в шахтата без сигнал: рапорт и подпис на телефона, после сами към сървъра", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await entra(page, UTENTI.MASTER);
  await page.goto("/ordini");
  await page.locator('tbody a[href^="/ordini/"]').first().click();
  await page.waitForURL(/\/ordini\/[0-9a-f-]{36}$/);

  const testo = unico("Sostituito contatto porta di piano");
  await page.getByRole("button", { name: "Nuovo rapportino" }).first().click();
  const form = page.getByRole("dialog");
  await form.getByLabel(/^Descrizione dell'intervento/).fill(testo);
  await form.getByLabel(/^Alla partenza/).selectOption("IN_SERVIZIO");

  // Мрежата пада точно преди „Salva".
  await context.setOffline(true);
  await form.getByRole("button", { name: "Salva", exact: true }).click();

  // Не грешка: „Firma e conferma“ се предлага веднага, рапортът е на телефона — с прегледа и отпечатъка,
  // сметнат тук (docs/spec/rapporto-intervento.md, т. 10).
  const firma = page.getByRole("dialog", { name: /salvato sul telefono/ });
  await expect(firma).toBeVisible();
  await expect(firma).toContainText(testo);
  await expect(firma).toContainText(
    /Impronta del rapportino mostrato: [0-9a-f]{16}/,
  );
  await firma.getByLabel(/^Nome e cognome del tecnico/).fill("Luca Bianchi");
  await firmaSu(page, firma.getByLabel("Firma del tecnico"), 1);
  await firma.getByLabel(/^Nome e cognome di chi firma/).fill("Mario Rossi");
  await firmaSu(page, firma.getByLabel("Firma di chi firma per il cliente"), 2);
  await firma.getByRole("button", { name: "Firma e conferma" }).click();
  await expect(firma).toBeHidden();

  const inCoda = page.getByRole("list", {
    name: "Rapportini salvati sul telefono",
  });
  await expect(inCoda).toContainText("Salvato sul telefono");
  await expect(inCoda).toContainText("firmato");
  await expect(
    page.getByRole("status").filter({ hasText: "Offline" }),
  ).toBeVisible();
  // Страницата остава достъпна и в това състояние.
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);

  // Мрежата се връща: опашката се праща сама — рапорт, после подпис.
  await context.setOffline(false);
  await expect(inCoda).toHaveCount(0, { timeout: 30_000 });
  const riga = page.locator("li", { hasText: testo });
  await expect(riga).toHaveCount(1);
  // Отпечатъкът от телефона е съвпаднал с този на сървъра: подписан и запечатан.
  await expect(riga).toContainText("Firmato e confermato da Mario Rossi");
});
