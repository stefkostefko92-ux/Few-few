// Ri.Ba. — docs/spec/riba.md, критерий 3: кандидат → дистинта → файл →
// „Pagato“ → фактурата е платена.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("дирекцията прави дистинта Ri.Ba., сваля файла и отбелязва платено", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/incassi/riba");
  const oggetto = unico("Canone Riba");
  const numero = await page.evaluate(async (oggetto) => {
    const h = { "Content-Type": "application/json" };
    const cond = (await (
      await fetch("/api/condomini?q=Torre%20Aurora")
    ).json()) as { righe: { id: string }[] };
    const scadenza = new Date(Date.now() + 20 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const f = (await (
      await fetch("/api/fatture", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          oggetto,
          condominioId: cond.righe[0].id,
          tipo: "EMESSA",
          modalitaPagamento: "MP12",
          dataScadenza: scadenza,
        }),
      })
    ).json()) as { id: string; numero: string };
    await fetch(`/api/fatture/${f.id}/voci`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        descrizione: "Canone di manutenzione",
        quantita: "1",
        prezzoUnitario: "250.00",
        aliquotaIva: "22",
      }),
    });
    await fetch(`/api/fatture/${f.id}/stato`, {
      method: "PATCH",
      headers: h,
      body: JSON.stringify({ stato: "EMESSA" }),
    });
    return f.numero;
  }, oggetto);
  await page.reload();

  // Само нашата фактура в дистинтата.
  await expect(page.getByLabel(`Seleziona ${numero}`)).toBeChecked();
  for (const box of await page
    .getByRole("checkbox", { name: /^Seleziona / })
    .all())
    if ((await box.getAttribute("aria-label")) !== `Seleziona ${numero}`)
      if (await box.isChecked()) await box.uncheck();
  await senzaViolazioni(page);
  await page
    .getByRole("button", { name: /^Crea distinta \(1 effetto/ })
    .click();
  await expect(page.getByRole("status")).toContainText("creata con 1 effetto");
  await expect(page.getByLabel(`Seleziona ${numero}`)).toHaveCount(0);

  await page
    .getByRole("region", { name: "Distinte" })
    .getByRole("link")
    .first()
    .click();
  await expect(page).toHaveURL(/\/incassi\/riba\/[0-9a-f-]{36}$/);
  const scarica = page.waitForEvent("download");
  await page
    .getByRole("link", { name: "Scarica il file per la banca" })
    .click();
  const file = await scarica;
  expect(file.suggestedFilename()).toMatch(/^\d+\.txt$/);

  await page.getByLabel("Seleziona l'effetto 1").check();
  await senzaViolazioni(page);
  await page.getByRole("button", { name: "Segna pagati (1)" }).click();
  await expect(page.getByRole("status")).toContainText("Pagati: 1");
  await expect(page.getByText("Pagato", { exact: true })).toBeVisible();
});
