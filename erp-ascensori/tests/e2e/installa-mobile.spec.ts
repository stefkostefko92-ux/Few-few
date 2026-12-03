// „Installa l'app“ на телефон (Pixel 7, Android): първо стъпките за Android, страницата се чете без хоризонтално
// превъртане.

import { test, expect } from "@playwright/test";

test("sul telefono Android: prima i passi per Android, niente scorrimento orizzontale", async ({
  page,
}) => {
  await page.goto("/installa");
  const titoli = page.getByRole("heading", { level: 2 });
  await expect(titoli.first()).toContainText("Android");
  await expect(titoli.first()).toContainText("il tuo dispositivo");
  const largo = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(largo).toBe(false);
});
