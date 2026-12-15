// Подготовка за периодичната проверка — docs/spec/verifica-periodica.md,
// критерий 3: дирекцията вижда какво липсва и планира техника с едно натискане.

import { test, expect } from "@playwright/test";
import { entra, UTENTI } from "./_aiuto";

test("дирекцията планира техника за проверката и точката става „In regola“", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/verifiche-periodiche");
  await expect(
    page.getByRole("heading", { name: "Verifiche periodiche" }),
  ).toBeVisible();
  const riga = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "MI-2024-0159" }) })
    .first();
  await expect(riga).toContainText("Da preparare");
  await expect(riga).toContainText(/Prevista il .* \(fra \d+ giorni\)/);
  const tecnico = riga
    .getByRole("listitem")
    .filter({ hasText: "Tecnico per la verifica" });
  await expect(tecnico).toContainText("Da fare");

  await riga.getByRole("button", { name: "Pianifica il tecnico" }).click();
  await expect(page.getByRole("status")).toContainText(
    /Ordine ODL-\d{4}-\d{4} creato/,
  );
  await expect(tecnico).toContainText("In regola");
  await expect(tecnico).toContainText(/Ordine ODL-\d{4}-\d{4}/);
  await expect(
    riga.getByRole("button", { name: "Pianifica il tecnico" }),
  ).toHaveCount(0);
});
