// Поръчки към доставчици — docs/spec/ordini-fornitore.md, критерий 3:
// от предложението до чернова, изпращане, получаване на две части, а
// наличността на склада се вижда.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("от минимума до склада: предложение, чернова, изпращане, две получавания", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/ordini-fornitore");
  const fornitore = unico("Ricambi Nord");
  const codice = unico("FUN");
  await page.evaluate(
    async ({ fornitore, codice }) => {
      const h = { "Content-Type": "application/json" };
      const f = (await (
        await fetch("/api/fornitori", {
          method: "POST",
          headers: h,
          body: JSON.stringify({ ragioneSociale: fornitore }),
        })
      ).json()) as { id: string };
      const a = (await (
        await fetch("/api/articoli", {
          method: "POST",
          headers: h,
          body: JSON.stringify({
            codice,
            nome: "Fune di trazione 10 mm",
            sogliaMinima: 10,
            prezzoAcquisto: "6.90",
            fornitoreId: f.id,
          }),
        })
      ).json()) as { id: string };
      await fetch("/api/movimenti", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          articoloId: a.id,
          tipo: "ENTRATA",
          quantita: 4,
        }),
      });
    },
    { fornitore, codice },
  );
  await page.reload();

  // Предложението: 2 × 10 − 4 = 16, групирано по доставчика.
  const proposta = page.getByRole("region", { name: "Proposta di riordino" });
  const riga = proposta.getByRole("row").filter({ hasText: codice });
  await expect(riga).toContainText("16");
  await senzaViolazioni(page);
  await proposta.getByRole("button", { name: /^Crea \d+ bozz/ }).click();
  await expect(page.getByRole("status")).toContainText("Bozze create");
  // Вече поръчано — изчезва от предложението.
  await expect(riga).toHaveCount(0);

  await page
    .getByRole("row")
    .filter({ hasText: fornitore })
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/\/ordini-fornitore\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /^OF-/ })).toBeVisible();
  await expect(page.getByText("Bozza", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Segna come inviato" }).click();
  await expect(page.getByText("Inviato", { exact: true })).toBeVisible();

  const arrivato = page.getByLabel(/^Quantità arrivata:/);
  await expect(arrivato).toHaveValue("16");
  await arrivato.fill("6");
  await page
    .getByRole("button", { name: "Registra la merce arrivata" })
    .click();
  await expect(page.getByRole("status")).toContainText(
    "resta merce da ricevere",
  );
  await expect(
    page.getByText("Ricevuto in parte", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("In magazzino: 10")).toBeVisible();
  await senzaViolazioni(page);

  // Остатъкът е подразбирането.
  await expect(arrivato).toHaveValue("10");
  await page
    .getByRole("button", { name: "Registra la merce arrivata" })
    .click();
  await expect(page.getByRole("status")).toContainText("ordine completo");
  await expect(page.getByText("Ricevuto", { exact: true })).toBeVisible();
  await expect(page.getByText("In magazzino: 20")).toBeVisible();
});
