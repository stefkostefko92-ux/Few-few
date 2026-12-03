// Общи помощници за E2E.

import type { Locator, Page } from "@playwright/test";

export const PASSWORD = "Ascensori!2026";
export const UTENTI = {
  MASTER: "master@erp-ascensori.local",
  ADMIN: "admin@erp-ascensori.local",
  DIREZIONE: "direzione@erp-ascensori.local",
  TECNICO: "tecnico@erp-ascensori.local",
  OPERATORE: "operatore@erp-ascensori.local",
} as const;

/** Влиза през ФОРМАТА, не през API: смисълът на този слой е самата форма. */
export async function entra(
  page: Page,
  email: string,
  password = PASSWORD,
): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Accedi" }).click();
  await page.waitForURL(/\/(dashboard|area-cliente|impianti|ordini|i\/)/, {
    timeout: 15_000,
  });
}

/** Уникален суфикс — фикстурите не се сблъскват между пусковете. */
let contatore = 0;
export function unico(prefisso = "E2E"): string {
  contatore += 1;
  return `${prefisso}-${Date.now().toString(36)}-${contatore}`;
}

/** Подпис с мишката върху платното; `seme` прави всеки подпис различен (повторен подпис се отказва). */
export async function firmaSu(
  page: Page,
  tela: Locator,
  seme = Math.floor(Math.random() * 1000),
): Promise<void> {
  await tela.scrollIntoViewIfNeeded();
  const box = (await tela.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++)
    await page.mouse.move(
      box.x + 20 + i * 15 + (seme % 7),
      box.y + box.height / 2 + (i % 2 ? 12 : -12) + ((seme >> i) % 5),
    );
  await page.mouse.up();
}
