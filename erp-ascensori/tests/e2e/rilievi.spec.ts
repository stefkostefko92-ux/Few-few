// Връзката с Rilievi — docs/spec/rilievi.md, критерий 3: ключ в
// „Integrazioni“ → импиант → „Confronta con Rilievi“ → прилагане; axe.
// Етап 2, критерий 4: „Importa da Rilievi“ → офертата → „Conferma
// approvazione“; axe.
// Фалшивият Rilievi слуша на 127.0.0.1:47812 (RILIEVI_URL на e2e сървъра).

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { entra, UTENTI, unico } from "./_aiuto";
import {
  RilieviFinto,
  CHIAVE_OK,
  type PreventivoFinto,
} from "../integration/_rilievi";

async function senzaViolazioni(page: import("@playwright/test").Page) {
  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);
}

const finto = new RilieviFinto();
test.beforeAll(() => finto.avvia(47812));
test.afterAll(() => finto.ferma());

// Етап 3, път A — преди ключа (тестовете в файла вървят по ред, един работник):
// връзките към Rilievi са в картата и без ключ, сравнението — не.
test("без ключ: „Apri in Rilievi“ и „Nuovo rilievo in Rilievi“, без сравнение", async ({
  page,
}) => {
  await entra(page, UTENTI.ADMIN);
  const matricola = unico("RILNOKEY").toUpperCase();
  const id = await page.evaluate(async (matricola) => {
    const r = await fetch("/api/impianti", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        matricola,
        marca: "Kone",
        modello: "MonoSpace",
        fermate: 5,
      }),
    });
    return ((await r.json()) as { id: string }).id;
  }, matricola);
  await page.goto(`/impianti/${id}`);
  const rilievo = page.getByRole("region", { name: "Rilievo sul posto" });
  await expect(
    rilievo.getByRole("link", { name: "Nuovo rilievo in Rilievi" }),
  ).toHaveAttribute(
    "href",
    `http://127.0.0.1:47812/schede/nuova?matricola=${encodeURIComponent(matricola)}&marca=Kone&fermate=5`,
  );
  await expect(
    rilievo.getByRole("button", { name: "Confronta con Rilievi" }),
  ).toHaveCount(0);
  await expect(rilievo).toContainText("serve la chiave di Rilievi");
  await senzaViolazioni(page);
});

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
  // Етап 3, път A: нов оглед с матрикулата и техническите данни на импианта.
  await expect(
    rilievo.getByRole("link", { name: "Nuovo rilievo in Rilievi" }),
  ).toHaveAttribute(
    "href",
    `http://127.0.0.1:47812/schede/nuova?matricola=${encodeURIComponent(matricola)}&marca=Otis&portataKg=480`,
  );
  await rilievo.getByRole("button", { name: "Confronta con Rilievi" }).click();
  await expect(rilievo.getByRole("cell", { name: "630" })).toBeVisible();
  await rilievo.getByLabel("Applica Fermate").uncheck();
  await senzaViolazioni(page);
  await rilievo
    .getByRole("button", { name: "Applica i campi scelti (1)" })
    .click();
  // Статусите са два: съобщението и списъкът с офертите на картата (етап 2).
  await expect(
    rilievo.getByRole("status").filter({ hasText: "Dati del rilievo" }),
  ).toContainText("Dati del rilievo applicati: 1 campo");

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

test("оферта от Rilievi → „Importa da Rilievi“ → „Conferma approvazione“", async ({
  page,
}) => {
  await entra(page, UTENTI.ADMIN);
  // Самостоятелен: ключът се слага и тук (тестовете може да вървят поотделно).
  await page.goto("/preventivi");
  await page.evaluate(async (chiave) => {
    await fetch("/api/integrazioni/rilievi", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chiave }),
    });
  }, CHIAVE_OK);
  const oggi = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
  }).format(new Date());
  const numero = 9000 + (Date.now() % 1000);
  const offerta: PreventivoFinto = {
    id: `cprve2e${Date.now()}`.padEnd(24, "0"),
    numero,
    data: oggi,
    validitaGiorni: 30,
    stato: "INVIATO",
    statoIl: new Date(Date.now() - 60_000).toISOString(),
    aggiornatoIl: new Date(Date.now() - 60_000).toISOString(),
    cliente: {
      nome: "Condominio Aurora",
      indirizzo: "Via Verdi 3, Milano",
      piva: null,
      email: null,
    },
    oggetto: unico("Sostituzione funi"),
    impianto: null,
    scheda: null,
    righe: [
      {
        codice: null,
        descrizione: "Manodopera",
        unita: "h",
        quantita: 3000,
        prezzo: 4500,
        sconto: 0,
        iva: 22,
      },
    ],
    note: null,
    condizioni: null,
    imponibile: 13500,
    imposta: 2970,
    totale: 16470,
  };
  finto.preventivi.push(offerta);

  await page.reload();
  await page.getByRole("link", { name: "Importa da Rilievi" }).click();
  await expect(
    page.getByRole("heading", { name: "Importa da Rilievi" }),
  ).toBeVisible();
  await page.getByLabel("Cerca nei preventivi di Rilievi").fill(String(numero));
  await page.getByRole("button", { name: "Cerca" }).click();
  await senzaViolazioni(page);
  await page
    .getByRole("button", { name: `Importa il preventivo ${numero}` })
    .click();
  await page.waitForURL(/\/preventivi\/[0-9a-f-]{36}$/);
  const sezione = page.getByRole("region", { name: "Da Rilievi Impianti" });
  await expect(sezione).toContainText(`preventivo n. ${numero}`);
  await expect(page.getByText(offerta.oggetto)).toBeVisible();

  // Приета в Rilievi → потвърждение тук.
  offerta.stato = "ACCETTATO";
  offerta.statoIl = new Date(Date.now() - 5_000).toISOString();
  await sezione.getByRole("button", { name: "Verifica in Rilievi" }).click();
  await expect(sezione.getByRole("status")).toContainText(
    "In Rilievi: Accettato",
  );
  await senzaViolazioni(page);
  page.once("dialog", (d) => void d.accept());
  await sezione.getByRole("button", { name: "Conferma approvazione" }).click();
  await expect(page.getByText("Approvato tramite")).toBeVisible();
  await expect(
    page.getByText("Rilievi Impianti", { exact: true }),
  ).toBeVisible();
});
