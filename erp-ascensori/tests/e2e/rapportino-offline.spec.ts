// Рапорт без покритие (docs/spec/rapportino-offline.md, критерий 3): мрежата
// се изключва НАИСТИНА (`setOffline`), рапортът и подписът остават на
// телефона и тръгват сами, когато мрежата се върне — един рапорт, подписан.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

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

  // Мрежата пада точно преди „Salva".
  await context.setOffline(true);
  await form.getByRole("button", { name: "Salva", exact: true }).click();

  // Не грешка: подписът се предлага веднага, рапортът е на телефона.
  const firma = page.getByRole("dialog", { name: /salvato sul telefono/ });
  await expect(firma).toBeVisible();
  const tela = firma.getByLabel("Spazio per la firma");
  const box = (await tela.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++)
    await page.mouse.move(
      box.x + 20 + i * 15,
      box.y + box.height / 2 + (i % 2 ? 12 : -12),
    );
  await page.mouse.up();
  await firma.getByLabel(/^Nome e cognome di chi firma/).fill("Mario Rossi");
  await firma.getByRole("button", { name: "Conferma la firma" }).click();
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
  await expect(riga).toContainText("Firmato da Mario Rossi");
});
