// PWA: страницата „Installa l'app“ е без вход, манифестът и service worker-ът са живи, бутонът се появява само когато
// браузърът предлага инсталиране (src/lib/pwa.ts, src/lib/pwa-browser.ts).

import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("le istruzioni senza accesso, il manifest valido, il service worker attivo", async ({
  page,
}) => {
  await page.goto("/installa");
  await expect(page).toHaveURL(/\/installa$/);
  await expect(
    page.getByRole("heading", { name: "Installa ERP Ascensori" }),
  ).toBeVisible();
  // На компютъра първо са стъпките за компютър, после iPhone/iPad и Android.
  const titoli = page.getByRole("heading", { level: 2 });
  await expect(titoli.first()).toContainText("Computer");
  await expect(titoli.first()).toContainText("il tuo dispositivo");
  await expect(titoli).toHaveCount(3);
  await expect(page.getByText(/Aggiungi alla schermata Home/)).toBeVisible();

  const v = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(v.violations.map((x) => x.id)).toEqual([]);

  const m = await page.evaluate(async () => {
    const r = await fetch("/manifest.webmanifest");
    return { stato: r.status, json: await r.json() };
  });
  expect(m.stato).toBe(200);
  expect(m.json.display).toBe("standalone");
  expect(m.json.start_url).toBe("/dashboard");
  expect(
    (m.json.icons as { sizes: string; purpose: string }[]).map(
      (i) => `${i.sizes} ${i.purpose}`,
    ),
  ).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);

  // Service worker-ът се регистрира малко след зареждането.
  const attivo = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready;
    return r.active?.state ?? null;
  });
  expect(["activating", "activated"]).toContain(attivo);
});

test("il pulsante «Installa l'app» compare solo quando il browser propone l'installazione", async ({
  page,
}) => {
  await page.goto("/installa");
  const pulsante = page.getByRole("button", { name: "Installa l'app" });
  await expect(pulsante).toHaveCount(0);
  // Каквото прави Chrome, когато сайтът може да се инсталира.
  await page.evaluate(() => {
    const e = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "accepted" }),
    });
    window.dispatchEvent(e);
  });
  await expect(pulsante).toBeVisible();
  await pulsante.click();
  await expect(page.getByRole("status")).toContainText("Installata");
  await expect(pulsante).toHaveCount(0);
});

test("dall'accesso si arriva alle istruzioni", async ({ page }) => {
  await page.goto("/login");
  await page
    .getByRole("link", { name: /Installa l'app sul telefono o sul computer/ })
    .click();
  await expect(page).toHaveURL(/\/installa$/);
});
