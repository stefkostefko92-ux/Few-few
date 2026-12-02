// Анализ на рисковете → оферта — docs/spec/analisi-rischi.md, критерий 3:
// техникът попълва огледа, дирекцията ражда офертата с едно натискане.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI } from "./_aiuto";

test("техникът попълва анализа, дирекцията ражда офертата", async ({
  page,
}) => {
  await entra(page, UTENTI.TECNICO);
  await page.goto("/impianti");
  await page.getByRole("link", { name: "MB-2023-0044" }).first().click();
  const sezione = page.getByRole("region", {
    name: "Analisi dei rischi (metodo UNI EN 81-80)",
  });
  await sezione.getByRole("button", { name: "Nuova analisi" }).click();
  await expect(
    page.getByRole("heading", { name: "Analisi dei rischi", level: 1 }),
  ).toBeVisible();

  const rischio3 = page.getByRole("group", {
    name: /^3 Precisione di arresto/,
  });
  await rischio3
    .getByRole("radio", { name: "Non conforme", exact: true })
    .check();
  await rischio3
    .getByLabel("Nota sul rischio 3")
    .fill("Gradino di 3 cm al piano terra");
  await page
    .getByRole("group", { name: /^31 Serrature delle porte di piano/ })
    .getByRole("radio", { name: "Non conforme", exact: true })
    .check();
  await page
    .getByRole("group", { name: /^1 Presenza di amianto/ })
    .getByRole("radio", { name: "Conforme", exact: true })
    .check();
  await expect(page.getByText(/Non conformi: A 2/)).toBeVisible();
  // Техникът не ражда оферти — бутонът не му се показва.
  await expect(
    page.getByRole("button", { name: "Genera preventivo" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Salva" }).click();
  await expect(page.getByRole("status")).toContainText("Analisi salvata");

  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);

  // Дирекцията отваря същия анализ и ражда офертата.
  const url = page.url();
  await page.context().clearCookies();
  await entra(page, UTENTI.DIREZIONE);
  await page.goto(url);
  await page.getByRole("button", { name: "Genera preventivo" }).click();
  await expect(page.getByRole("status")).toContainText(
    /Preventivo PRV-\d{4}-\d{4} creato in bozza/,
  );
  await page.getByRole("link", { name: /^Preventivo PRV-/ }).click();
  await expect(
    page.getByText(/Rischio n\. 3 — Precisione di arresto/),
  ).toBeVisible();
  await expect(page.getByText(/Rischio n\. 31 — Serrature/)).toBeVisible();
});
