// Повикванията през браузъра (docs/spec/chiamate.md, критерий 4): операторът
// записва и възлага; живущият сканира, подава и следи — без вход.

import { test, expect, type Page } from "@playwright/test";
import { entra, UTENTI } from "./_aiuto";

function sentinella(page: Page) {
  const problemi: string[] = [];
  page.on("pageerror", (e) => problemi.push(`JS: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 500)
      problemi.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  page.on("dialog", (d) => void d.accept());
  return problemi;
}

test("операторът записва повикване и го прави ордин с предложения техник", async ({
  page,
}) => {
  const problemi = sentinella(page);
  await entra(page, UTENTI.OPERATORE);
  await page.goto("/chiamate");
  // Сийдът има дежурство без дупки — някой е дежурен сега.
  await expect(page.getByText(/Reperibile ora:/)).toBeVisible();

  await page.getByRole("button", { name: "Nuova chiamata" }).click();
  const d = page.getByRole("dialog");
  await d.getByRole("radio", { name: "Persona bloccata in cabina" }).check();
  const imp = d.getByLabel("Impianto", { exact: true });
  await expect.poll(() => imp.locator("option").count()).toBeGreaterThan(1);
  await imp.selectOption({ index: 1 });
  await d.getByLabel("Telefono per richiamare").fill("+39 02 1234567");
  await d.getByRole("button", { name: "Registra chiamata" }).click();

  // Направо в решението: блокиран човек → дежурният е предложен.
  const dett = page.getByRole("dialog", { name: /Chiamata CH-/ });
  await expect(dett.getByText(/Suggerito: .*reperibile/)).toBeVisible();
  await expect(dett.getByLabel("Tecnico")).not.toHaveValue("");
  await dett.getByRole("button", { name: "Crea ordine e assegna" }).click();
  // Операторът създава ордина, но детайлът му е TECNICO+ — номерът е текст,
  // не връзка към „Permessi insufficienti".
  await expect(dett.getByText(/^ODL-\d{4}-\d{4}$/)).toBeVisible();
  await expect(dett.getByRole("link", { name: /^ODL-/ })).toHaveCount(0);
  expect(problemi, problemi.join("\n")).toEqual([]);
});

test("живущият сканира стикера, подава сигнал и вижда статуса — без вход", async ({
  page,
}) => {
  const problemi = sentinella(page);
  await page.goto("/i/MI-2024-0158");
  await expect(
    page.getByRole("heading", { name: "Segnala un guasto" }),
  ).toBeVisible();
  // Безопасността е над формата.
  await expect(page.getByRole("link", { name: "112" })).toBeVisible();
  await page.getByRole("radio", { name: "L'ascensore non funziona" }).check();
  await page
    .getByLabel(/^Descrizione/)
    .fill("La cabina non parte dal piano terra");
  await page.getByLabel("Desidero essere richiamato").check();
  await page.getByLabel("Telefono").fill("+39 333 7654321");
  await page.getByRole("button", { name: "Invia la segnalazione" }).click();
  await page.waitForURL(/\/s\/[A-Za-z0-9_-]{22}$/);
  await expect(
    page.getByRole("heading", { name: "Segnalazione ricevuta" }),
  ).toBeVisible();
  // Телефонът не стои на публичната страница.
  await expect(page.getByText("333 7654321")).toHaveCount(0);
  expect(problemi, problemi.join("\n")).toEqual([]);
});

test("дежурствата: ниво RESPONSABILE+ добавя смяна, застъпването се отказва с думи", async ({
  page,
}) => {
  const problemi = sentinella(page);
  // DIREZIONE е над RESPONSABILE — пише смени.
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/reperibilita");
  await page.getByRole("button", { name: "Nuovo turno" }).click();
  const d = page.getByRole("dialog");
  const t = d.getByLabel("Tecnico");
  await expect.poll(() => t.locator("option").count()).toBeGreaterThan(1);
  await t.selectOption({ index: 1 });
  // Предложението (довечера) пада в седмичната смяна на сийда → отказ.
  await d.getByRole("button", { name: "Salva turno" }).click();
  await expect(d.getByRole("alert")).toContainText("sovrappone");
  expect(problemi, problemi.join("\n")).toEqual([]);
});
