// След `next build` (static export): страниците под /en/ и /it/ получават
// своя `<html lang>`. Коренният layout е общ за всички езици и рендерира
// lang="bg"; I18nProvider го поправяше чак след хидратация — без JS и за
// ботовете английската страница беше обявена като българска (WCAG 3.1.1).
/* global process */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
const LOCALES = ["en", "it"];

function* htmlFiles(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* htmlFiles(p);
    else if (name.endsWith(".html")) yield p;
  }
}

let fixed = 0;
for (const locale of LOCALES) {
  for (const file of htmlFiles(join(OUT, locale))) {
    const html = readFileSync(file, "utf8");
    const next = html.replace(/<html lang="bg"/, `<html lang="${locale}"`);
    if (next === html) {
      if (!html.includes(`<html lang="${locale}"`)) throw new Error(`html-lang: няма <html lang> в ${file}`);
      continue;
    }
    writeFileSync(file, next);
    fixed++;
  }
}
process.stdout.write(`html-lang: ${fixed} страници с lang на езика си\n`);
