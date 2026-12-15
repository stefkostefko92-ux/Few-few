// „Importa dati“ — docs/spec/importazione.md, критерий 3: шаблон → качване на
// CSV → преглед с един грешен ред → внасяне на останалите; axe.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("администраторът внася доставчици от CSV с преглед", async ({ page }) => {
  await entra(page, UTENTI.ADMIN);
  await page.goto("/importa");
  await page.getByLabel("Dati").selectOption({ label: "Fornitori" });
  await expect(
    page.getByRole("link", { name: "Scarica il modello CSV" }),
  ).toHaveAttribute("href", "/api/import/modello?entita=fornitori");

  const a = unico("ImpE2E-A");
  const b = unico("ImpE2E-B");
  await page.getByLabel("File CSV o Excel (.xlsx)").setInputFiles({
    name: "fornitori.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      `Ragione sociale;Partita IVA;Email\r\n${a};;a@example.it\r\n;123;senza-nome@example.it\r\n${b};;b@example.it\r\n`,
    ),
  });
  await expect(page.getByRole("status")).toContainText(
    "2 pronte · 1 da correggere",
  );
  await expect(
    page.getByRole("cell", { name: /Ragione sociale: campo obbligatorio/ }),
  ).toBeVisible();
  await senzaViolazioni(page);

  await page.getByRole("button", { name: "Importa 2 righe pronte" }).click();
  await expect(page.getByRole("status")).toContainText("Importate: 2");
  await senzaViolazioni(page);

  // Второ качване на същия файл: внесените са „Già presente“.
  await page.getByLabel("File CSV o Excel (.xlsx)").setInputFiles({
    name: "fornitori.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`Ragione sociale\r\n${a}\r\n`),
  });
  await expect(page.getByRole("status")).toContainText(
    "0 pronte · 0 da correggere · 1 già presenti",
  );
});
