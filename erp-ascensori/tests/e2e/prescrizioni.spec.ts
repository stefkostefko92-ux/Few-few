// Предписанията стават работа — docs/spec/prescrizioni.md, критерий 3.

import { test, expect } from "@playwright/test";
import { entra, UTENTI, unico } from "./_aiuto";

test("дирекцията вписва проверка с предписания и вижда ордина", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/impianti");
  const matricola = unico("PRE").toUpperCase();
  const id = await page.evaluate(async (matricola) => {
    const r = await fetch("/api/impianti", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matricola, marca: "Otis", modello: "Gen2" }),
    });
    return ((await r.json()) as { id: string }).id;
  }, matricola);

  await page.goto(`/impianti/${id}`);
  await page.getByRole("button", { name: "Registra verifica" }).click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Esito").selectOption("CON_PRESCRIZIONI");
  // Формата казва какво ще се случи, преди да се натисне „Salva".
  await expect(dialogo).toContainText("si crea subito un ordine di lavoro");
  const fra = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
  await dialogo.getByLabel("Termine per le prescrizioni").fill(fra);
  await dialogo
    .getByLabel("Prescrizioni", { exact: true })
    .fill("Ripristinare il citofono di emergenza in cabina");
  await dialogo.getByRole("button", { name: "Salva" }).click();
  await expect(dialogo).toBeHidden();

  // Под проверката: отворени, с ордин, към който се стига с едно натискане.
  await expect(
    page.getByText(/Prescrizioni: Ripristinare il citofono/),
  ).toContainText("Aperte");
  await expect(
    page.getByRole("link", { name: /^ODL-\d{4}-\d{4}$/ }),
  ).toBeVisible();
});

test("просроченото от демото е най-отгоре; нов ордин с едно натискане", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/prescrizioni");
  await expect(
    page.getByRole("heading", { name: "Prescrizioni degli organismi" }),
  ).toBeVisible();
  const prima = page.getByRole("listitem").first();
  await expect(prima).toContainText("Scadute");
  await expect(prima).toContainText(/scadute da \d+ giorni/);

  const riga = page
    .getByRole("listitem")
    .filter({ hasText: "illuminazione di emergenza in cabina" });
  await riga.getByRole("button", { name: "Crea ordine di lavoro" }).click();
  await expect(page.getByRole("status")).toContainText(
    /Ordine ODL-\d{4}-\d{4} creato/,
  );
  await expect(riga.getByRole("link", { name: /^ODL-/ })).toBeVisible();
  await expect(
    riga.getByRole("button", { name: "Crea ordine di lavoro" }),
  ).toHaveCount(0);

  // Таблото го брои и води тук.
  await page.goto("/dashboard");
  const kpi = page.getByRole("link", { name: /Prescrizioni scadute/ });
  await expect(kpi).toHaveAttribute("href", "/prescrizioni");
});
