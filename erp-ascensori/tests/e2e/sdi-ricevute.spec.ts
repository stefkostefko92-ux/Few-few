// Пакет XML и квитанциите от SDI — docs/spec/sdi-ricevute.md, критерий 3:
// пакет → „Segna come trasmesse“ → импорт на RC → фактурата е „Consegnata“.

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

test("дирекцията сваля пакета, отбелязва подаването и внася квитанцията", async ({
  page,
}) => {
  await entra(page, UTENTI.DIREZIONE);
  await page.goto("/fatture/sdi");
  const oggetto = unico("SdI e2e");
  const numero = await page.evaluate(async (oggetto) => {
    const h = { "Content-Type": "application/json" };
    const amm = (await (
      await fetch("/api/amministratori?q=Bianchi")
    ).json()) as { righe: { id: string }[] };
    const f = (await (
      await fetch("/api/fatture", {
        method: "POST",
        headers: h,
        body: JSON.stringify({
          oggetto,
          amministratoreId: amm.righe[0].id,
          tipo: "EMESSA",
        }),
      })
    ).json()) as { id: string; numero: string };
    await fetch(`/api/fatture/${f.id}/voci`, {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        descrizione: "Manutenzione ordinaria impianto",
        quantita: "1",
        prezzoUnitario: "180.00",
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

  // Само нашата фактура.
  await page.getByLabel(`Seleziona ${numero}`).check();
  await senzaViolazioni(page);
  const scarica = page.waitForEvent("download");
  await page
    .getByRole("button", { name: /^Scarica pacchetto XML \(1\)/ })
    .click();
  const zip = await scarica;
  expect(zip.suggestedFilename()).toMatch(/^fatture_sdi_\d+\.zip$/);
  await expect(page.getByRole("status")).toContainText(
    "Pacchetto scaricato: 1",
  );

  await page.getByLabel(`Seleziona ${numero}`).check();
  await page.getByRole("button", { name: "Segna come trasmesse (1)" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Segnate come trasmesse: 1",
  );
  await expect(page.getByLabel(`Seleziona ${numero}`)).toHaveCount(0);

  // Квитанцията от SDI за същия файл.
  const nomeFile = await page.evaluate(async (numero) => {
    const r = (await (
      await fetch(`/api/fatture?q=${encodeURIComponent(numero)}`)
    ).json()) as { righe: { progressivoInvio: string }[] };
    return `IT12345678903_${r.righe[0].progressivoInvio}.xml`;
  }, numero);
  await page.getByLabel("File XML delle ricevute").setInputFiles({
    name: nomeFile.replace(".xml", "_RC_001.xml"),
    mimeType: "application/xml",
    buffer: Buffer.from(
      `<?xml version="1.0"?><ns2:RicevutaConsegna xmlns:ns2="http://www.fatturapa.gov.it/sdi/messaggi/v1.0"><IdentificativoSdI>77001</IdentificativoSdI><NomeFile>${nomeFile}</NomeFile><DataOraRicezione>2026-12-01T10:00:00+01:00</DataOraRicezione><DataOraConsegna>2026-12-01T10:02:00+01:00</DataOraConsegna></ns2:RicevutaConsegna>`,
    ),
  });
  await expect(
    page.getByRole("cell", { name: `Importata: ${numero} → Consegnata` }),
  ).toBeVisible();
  await senzaViolazioni(page);
});
