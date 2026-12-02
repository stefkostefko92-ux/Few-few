// Административното спиране по чл. 14, ал. 1 D.P.R. 162/1999 (действащият текст):
// спряната уредба се пуска САМО с извънредна проверка с благоприятен изход, а
// вписването ѝ носи датата на следващата периодична от протокола. Формата трябва
// да го каже сама — човекът не бива да научава правилото от отказ на сървъра.

import { test, expect, type Page } from "@playwright/test";
import { entra, unico, UTENTI } from "./_aiuto";

/** През браузъра, не през `page.request`: бисквитката на сесията е `secure`. */
async function api(page: Page, url: string, corpo: unknown) {
  return page.evaluate(
    async ([u, c]) => {
      const r = await fetch(u as string, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(c),
      });
      return { stato: r.status, dati: await r.json() };
    },
    [url, corpo] as const,
  );
}

test("спряната уредба: формата предлага извънредна проверка и иска датата на следващата", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  const imp = await api(page, "/api/impianti", {
    matricola: unico("FA"),
    marca: "Otis",
    modello: "Gen2",
    matricolaComune: unico("MI"),
    comune: "Milano",
    tipo: "ASCENSORE",
  });
  expect(imp.stato, JSON.stringify(imp.dati)).toBe(201);
  const id = (imp.dati as { id: string }).id;
  const neg = await api(page, `/api/impianti/${id}/verifiche`, {
    data: "2026-04-01",
    esito: "NEGATIVO",
  });
  expect(neg.stato, JSON.stringify(neg.dati)).toBe(201);

  await page.goto(`/impianti/${id}`);
  await expect(
    page.getByText("Impianto in fermo amministrativo."),
  ).toBeVisible();
  await expect(page.getByText(/art\. 14 c\.1/).first()).toBeVisible();

  await page.getByRole("button", { name: "Registra verifica" }).click();
  const dialogo = page.getByRole("dialog", { name: "Registra verifica" });
  await expect(dialogo.getByLabel("Tipo di verifica")).toHaveValue(
    "STRAORDINARIA",
  );
  const prossima = dialogo.getByLabel("Prossima verifica periodica");
  await expect(prossima).toBeVisible();
  await expect(prossima).toHaveAttribute("required", "");

  // Periodica: la data sparisce e il testo dice che l'impianto resta fermo.
  await dialogo.getByLabel("Tipo di verifica").selectOption("PERIODICA");
  await expect(prossima).toHaveCount(0);
  await expect(
    dialogo.getByText(/resta in fermo amministrativo/),
  ).toBeVisible();

  await dialogo.getByLabel("Tipo di verifica").selectOption("STRAORDINARIA");
  await dialogo.getByLabel("Data", { exact: true }).fill("2026-06-01");
  await dialogo.getByLabel("Prossima verifica periodica").fill("2028-04-01");
  await dialogo.getByRole("button", { name: "Salva" }).click();
  await expect(dialogo).toHaveCount(0);

  await expect(page.getByText("Impianto in fermo amministrativo.")).toHaveCount(
    0,
  );
  await expect(page.getByText(/prossima: 01\/04\/2028/)).toBeVisible();
});
