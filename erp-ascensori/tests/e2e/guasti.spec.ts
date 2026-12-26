// Ранно предупреждение за чести повреди — docs/spec/guasti-ricorrenti.md,
// критерий 3: демо импиантът, спрял три пъти за 90 дни, е на страницата, на
// таблото и в картата си.

import { test, expect } from "@playwright/test";
import { entra, UTENTI } from "./_aiuto";

test("операторът вижда импианта, който спира твърде често", async ({
  page,
}) => {
  await entra(page, UTENTI.OPERATORE);
  await page.goto("/guasti");
  await expect(
    page.getByRole("heading", { name: "Guasti ricorrenti" }),
  ).toBeVisible();
  const riga = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "MI-2024-0159" }) });
  await expect(riga).toContainText(/Attenzione|Critico/);
  await expect(riga).toContainText(/\d+ guasti in 90 giorni/);
  await expect(
    riga.getByRole("list", { name: /Ultimi guasti di MI-2024-0159/ }),
  ).toContainText("CH-");

  // Картата на импианта казва същото — с числата, не само с цвят.
  await riga.getByRole("link", { name: "MI-2024-0159" }).click();
  await expect(page.getByRole("status").first()).toContainText(
    /Guasti ricorrenti — (Attenzione|Critico): \d+ guasti in 90 giorni/,
  );

  await page.goto("/dashboard");
  await expect(
    page.getByRole("link", { name: /^Guasti ricorrenti \d+$/ }),
  ).toHaveAttribute("href", "/guasti");
});
