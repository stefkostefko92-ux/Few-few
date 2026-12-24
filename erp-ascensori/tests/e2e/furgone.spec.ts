// Складът в буса — docs/spec/magazzino-furgone.md, критерий 3: carico в бус
// от офиса → техникът вижда наличността в „Il mio furgone“ → търсене по
// баркод; axe в двата екрана.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("офисът товари буса, техникът го вижда и търси по баркод", async ({
  page,
}) => {
  const ufficio = page;
  await entra(ufficio, UTENTI.DIREZIONE);
  const codice = unico("FURG").toUpperCase();
  const barcode = `80${Date.now()}`.slice(0, 13);
  await ufficio.evaluate(
    async ({ codice, barcode }) => {
      const h = { "Content-Type": "application/json" };
      const a = (await (
        await fetch("/api/articoli", {
          method: "POST",
          headers: h,
          body: JSON.stringify({ codice, barcode, nome: "Contatto porta" }),
        })
      ).json()) as { id: string };
      await fetch("/api/movimenti", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          articoloId: a.id,
          tipo: "ENTRATA",
          quantita: 5,
        }),
      });
    },
    { codice, barcode },
  );

  await ufficio.goto("/furgoni");
  await ufficio.getByRole("button", { name: "GA123BC" }).click();
  const cerca = ufficio.getByRole("region", { name: "Cerca un articolo" });
  await cerca.getByLabel("Codice a barre o codice").fill(codice);
  await cerca.getByRole("button", { name: "Cerca", exact: true }).click();
  await expect(
    cerca.getByText("Nel furgone: 0 · In magazzino: 5"),
  ).toBeVisible();
  await cerca.getByLabel("Quantità").fill("2");
  await cerca.getByRole("button", { name: "Carica dal magazzino" }).click();
  await expect(ufficio.getByRole("status")).toContainText(
    `Caricati 2 × ${codice} nel furgone`,
  );
  await expect(
    cerca.getByText("Nel furgone: 2 · In magazzino: 3"),
  ).toBeVisible();
  await senzaViolazioni(ufficio);

  // Същият браузър, друг човек: сесията на офиса се маха.
  await page.context().clearCookies();
  const tecnico = page;
  await entra(tecnico, UTENTI.TECNICO);
  await tecnico.goto("/il-mio-furgone");
  const riga = tecnico.getByRole("row", { name: new RegExp(codice) });
  await expect(riga).toContainText("2");
  const suo = tecnico.getByRole("region", { name: "Cerca un articolo" });
  // Скенерът-клавиатура пише кода и натиска Enter.
  await suo.getByLabel("Codice a barre o codice").fill(barcode);
  await suo.getByLabel("Codice a barre o codice").press("Enter");
  await expect(suo.getByText("Nel furgone: 2 · In magazzino: 3")).toBeVisible();
  await senzaViolazioni(tecnico);
});
