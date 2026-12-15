// Абонаментите — издаване на пакет и ISTAT (docs/spec/canoni-istat.md,
// критерий 4).

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("дирекцията издава пакет: годната — издадена, непълната — с причината", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/fatture/emissione");
  const [buona, monca] = await page.evaluate(async () => {
    const h = { "Content-Type": "application/json" };
    const studi = (await (
      await fetch("/api/amministratori?size=50")
    ).json()) as { righe: { id: string; ragioneSociale: string | null }[] };
    const studio = studi.righe.find((r) =>
      r.ragioneSociale?.includes("Bianchi"),
    )!;
    const crea = async (amministratoreId: string | null) => {
      const f = (await (
        await fetch("/api/fatture", {
          method: "POST",
          headers: h,
          body: JSON.stringify({
            oggetto: "Canone di prova",
            amministratoreId,
            tipo: "EMESSA",
          }),
        })
      ).json()) as { id: string; numero: string };
      await fetch(`/api/fatture/${f.id}/voci`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          descrizione: "Canone",
          quantita: "1",
          prezzoUnitario: "300",
          aliquotaIva: "22",
        }),
      });
      return f.numero;
    };
    return [await crea(studio.id), await crea(null)];
  });
  await page.getByLabel("Solo canoni dei contratti").uncheck();
  await expect(page.getByLabel(`Seleziona ${buona}`)).toBeChecked();
  await expect(page.getByLabel(`Seleziona ${monca}`)).toBeDisabled();
  await senzaViolazioni(page);

  // Само годната: другите чернови от други тестове не се пипат тук.
  for (const box of await page
    .getByRole("checkbox", { name: /^Seleziona / })
    .all())
    if (
      (await box.isChecked()) &&
      (await box.getAttribute("aria-label")) !== `Seleziona ${buona}`
    )
      await box.uncheck();
  await page.getByRole("button", { name: "Emetti le selezionate" }).click();
  await expect(page.getByRole("status")).toContainText(`Emesse 1: ${buona}`);
  await expect(page.getByLabel(`Seleziona ${buona}`)).toHaveCount(0);
});

test("дирекцията задава клаузата и прилага ISTAT с преглед", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/contratti/istat");
  const oggetto = unico("Manutenzione ISTAT");
  const numero = await page.evaluate(async (oggetto) => {
    const h = { "Content-Type": "application/json" };
    const c = (await (
      await fetch("/api/contratti", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          oggetto,
          canone: "1200.00",
          dataInizio: "2026-01-01",
          dataFine: "2028-12-31",
        }),
      })
    ).json()) as { id: string; numero: string };
    await fetch(`/api/contratti/${c.id}/stato`, {
      method: "PATCH",
      headers: h,
      body: JSON.stringify({ stato: "ATTIVO" }),
    });
    return c.numero;
  }, oggetto);
  await page.reload();
  await page.getByLabel(`Quota ISTAT di ${numero}`).selectOption("100");
  await expect(page.getByLabel(`Quota ISTAT di ${numero}`)).toHaveValue("100");

  await page.getByLabel("Anno").fill("2026");
  await page.getByLabel("Variazione (%)").fill("1,3");
  await page.getByLabel("Riferimento").fill("FOI settembre 2026");
  await page.getByRole("button", { name: "Anteprima" }).click();
  const riga = page.getByRole("row").filter({ hasText: numero });
  await expect(riga).toContainText("1215,60 €");
  await senzaViolazioni(page);

  // Смяна на параметър след прегледа го обезсилва: прилага се само видяното.
  await page.getByLabel("Variazione (%)").fill("13");
  await expect(riga).toHaveCount(0);
  await page.getByLabel("Variazione (%)").fill("1,3");
  await page.getByRole("button", { name: "Anteprima" }).click();
  await expect(riga).toContainText("1215,60 €");

  // Само нашият договор.
  for (const box of await page
    .getByRole("checkbox", { name: /^Applica a / })
    .all())
    if ((await box.getAttribute("aria-label")) !== `Applica a ${numero}`)
      await box.uncheck();
  await page.getByRole("button", { name: /^Applica a 1 contratto$/ }).click();
  await expect(page.getByRole("status")).toContainText("Canoni adeguati: 1");
});
