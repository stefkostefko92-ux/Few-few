// Обиколки по зони — docs/spec/giri.md, критерий 3: диспечерът дава цяла зона
// на техник с едно натискане; маршрутът води към Maps; страницата е достъпна.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

test("диспечерът разпределя зона, маршрутът е към Maps", async ({ page }) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/giri");
  // Две посещения в СЛЕДВАЩИЯ месец — от самата страница, с бисквитката ѝ.
  const comune = unico("Zona").replace(/[^A-Za-z]/g, "");
  await page.evaluate(async (comune) => {
    const h = { "Content-Type": "application/json" };
    const imp = await (
      await fetch("/api/impianti", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          matricola: `G-${comune}`.toUpperCase(),
          marca: "Kone",
          modello: "MonoSpace",
          comune,
          indirizzo: "Via Manzoni 12",
        }),
      })
    ).json();
    const d = new Date();
    for (const giorno of [5, 6])
      await fetch("/api/ordini", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          oggetto: `Visita ${giorno}`,
          impiantoId: imp.id,
          dataInizio: new Date(
            d.getFullYear(),
            d.getMonth() + 1,
            giorno,
            9,
          ).toISOString(),
        }),
      });
  }, comune);

  await page.getByRole("button", { name: "Mese successivo" }).click();
  const zona = page.getByRole("region", { name: comune });
  await expect(zona).toContainText("2 da assegnare");
  await expect(
    zona.getByRole("link", { name: /Apri percorso in Maps/ }),
  ).toHaveAttribute(
    "href",
    /^https:\/\/www\.google\.com\/maps\/dir\/.*Via\+Manzoni\+12/,
  );

  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);

  const scelta = zona.getByLabel(`Tecnico per la zona ${comune}`);
  await expect.poll(() => scelta.locator("option").count()).toBeGreaterThan(1);
  await scelta.selectOption({ index: 1 });
  await zona.getByRole("button", { name: "Assegna la zona" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "2 visite assegnate" }),
  ).toBeVisible();
  await expect(zona).toContainText("tutti assegnati");
});
