// Връзката с Rilievi — docs/spec/rilievi.md, критерий 3: ключ в
// „Integrazioni“ → импиант → „Confronta con Rilievi“ → прилагане; axe.
// Фалшивият Rilievi слуша на 127.0.0.1:47812 (RILIEVI_URL на e2e сървъра).

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";
import { RilieviFinto, CHIAVE_OK } from "../integration/_rilievi";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

const finto = new RilieviFinto();
test.beforeAll(() => finto.avvia(47812));
test.afterAll(() => finto.ferma());

test("ключ в Integrazioni → сравнение в импианта → прилагане", async ({
  page,
}) => {
  await entra(page, UTENTI.ADMIN);
  await page.goto("/integrazioni");
  const sezione = page.getByRole("region", { name: "Rilievi Impianti" });
  await sezione
    .getByLabel(/Chiave API di Rilievi|Sostituisci la chiave/)
    .fill(CHIAVE_OK);
  await sezione.getByRole("button", { name: "Salva chiave" }).click();
  await expect(sezione.getByRole("status")).toContainText("Chiave salvata");
  await sezione.getByRole("button", { name: "Verifica collegamento" }).click();
  await expect(sezione.getByRole("status")).toContainText(
    "Collegamento riuscito",
  );
  await senzaViolazioni(page);

  const matricola = unico("RILE2E").toUpperCase();
  const id = await page.evaluate(async (matricola) => {
    const r = await fetch("/api/impianti", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        matricola,
        marca: "Otis",
        modello: "Gen2",
        portata: 480,
      }),
    });
    return ((await r.json()) as { id: string }).id;
  }, matricola);
  finto.schede.push({
    id: `c${Date.now()}e2e`,
    matricola,
    aggiornataIl: new Date().toISOString(),
    campi: { marca: "Otis", portataKg: "630", fermate: 4 },
  });

  await page.goto(`/impianti/${id}`);
  const rilievo = page.getByRole("region", { name: "Rilievo sul posto" });
  await expect(
    rilievo.getByRole("link", { name: "Apri in Rilievi" }),
  ).toHaveAttribute(
    "href",
    `http://127.0.0.1:47812/schede?q=${encodeURIComponent(matricola)}`,
  );
  await rilievo.getByRole("button", { name: "Confronta con Rilievi" }).click();
  await expect(rilievo.getByRole("cell", { name: "630" })).toBeVisible();
  await rilievo.getByLabel("Applica Fermate").uncheck();
  await senzaViolazioni(page);
  await rilievo
    .getByRole("button", { name: "Applica i campi scelti (1)" })
    .click();
  await expect(rilievo.getByRole("status")).toContainText(
    "Dati del rilievo applicati: 1 campo",
  );

  // Обратната връзка от Rilievi: защитеният адрес по матрикула води до
  // картата (без оглед на регистъра); без вход — към входа, после обратно.
  await page.goto(
    `/impianti/matricola/${encodeURIComponent(matricola.toLowerCase())}`,
  );
  await page.waitForURL(new RegExp(`/impianti/${id}$`));
  await page.context().clearCookies();
  await page.goto(`/impianti/matricola/${encodeURIComponent(matricola)}`);
  await page.waitForURL(/\/login\?da=/);
});
