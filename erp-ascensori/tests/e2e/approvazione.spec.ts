// Одобрение на офертата онлайн — docs/spec/approvazione-preventivo.md,
// критерий 3: офисът създава връзката, администраторът решава без вход,
// офисът вижда кой и кога.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

test("администраторът приема офертата по връзката, офисът вижда името", async ({
  page,
  browser,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/preventivi");
  const oggetto = unico("Ammodernamento");
  const id = await page.evaluate(async (oggetto) => {
    const h = { "Content-Type": "application/json" };
    const p = (await (
      await fetch("/api/preventivi", {
        method: "POST",
        headers: h,
        body: JSON.stringify({ oggetto }),
      })
    ).json()) as { id: string };
    await fetch(`/api/preventivi/${p.id}/voci`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        descrizione: "Nuove serrature con contatto di controllo",
        quantita: "4",
        prezzoUnitario: "180,50",
        aliquotaIva: "22",
      }),
    });
    await fetch(`/api/preventivi/${p.id}/stato`, {
      method: "PATCH",
      headers: h,
      body: JSON.stringify({ stato: "INVIATO" }),
    });
    return p.id;
  }, oggetto);

  await page.goto(`/preventivi/${id}`);
  await page.getByRole("button", { name: "Crea link di approvazione" }).click();
  const url = await page.getByLabel("Link di approvazione").inputValue();
  expect(url).toMatch(/\/approva\/[A-Za-z0-9_-]{22}$/);

  // Администраторът — без сесия, в двете теми.
  for (const colorScheme of ["light", "dark"] as const) {
    const ctx = await browser.newContext({ colorScheme });
    const pub = await ctx.newPage();
    await pub.goto(new URL(url).pathname);
    await expect(pub.getByRole("heading", { level: 1 })).toContainText(
      /Preventivo PRV-/,
    );
    await expect(pub.getByText(oggetto)).toBeVisible();
    const v = await new AxeBuilder({ page: pub })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      v.violations.map((x) => x.id),
      colorScheme,
    ).toEqual([]);
    if (colorScheme === "dark") {
      await pub.getByLabel("Nome e cognome").fill("Mario Rossi");
      await pub.getByLabel(/Dichiaro di essere autorizzato/).check();
      await pub.getByRole("button", { name: "Accetta il preventivo" }).click();
      await expect(pub.getByRole("status")).toContainText(
        "Approvato da Mario Rossi",
      );
    }
    await ctx.close();
  }

  await page.reload();
  await expect(page.getByText(/Approvato online da/)).toContainText(
    "Mario Rossi",
  );
});
