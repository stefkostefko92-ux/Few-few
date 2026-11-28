// Копира самохостваните шрифтове (Piazzolla, Sofia Sans, Sofia Sans Extra Condensed и IBM Plex Mono —
// всички SIL OFL 1.1) от @fontsource в
// public/fonts/ и пише public/fonts/fonts.css с @font-face по подмножество (unicode-range) — браузърът
// тегли само подмножествата, които страницата ползва. Без CDN: CSP е font-src 'self'.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'fonts');
const SUBSETS = ['latin', 'latin-ext', 'cyrillic'];
const FAMILIES = [
  // Облик „Гилош“: Piazzolla — гравюрните заглавия и сумите; Sofia Sans — текстът; Extra Condensed —
  // само серийните номера „като номинал“. Plex Mono остава за XML и код.
  { pkg: 'piazzolla', family: 'Piazzolla', weights: [500, 600] },
  { pkg: 'sofia-sans', family: 'Sofia Sans', weights: [400, 500, 600, 700] },
  { pkg: 'sofia-sans-extra-condensed', family: 'Sofia Sans Extra Condensed', weights: [700] },
  { pkg: 'ibm-plex-mono', family: 'IBM Plex Mono', weights: [400, 500] },
];

mkdirSync(out, { recursive: true });
const rules = [];
for (const { pkg, family, weights } of FAMILIES) {
  const base = join(root, 'node_modules', '@fontsource', pkg);
  // unicode.json е източникът на unicode-range за всяко подмножество.
  const ranges = JSON.parse(readFileSync(join(base, 'unicode.json'), 'utf8'));
  for (const weight of weights) {
    for (const subset of SUBSETS) {
      const range = ranges[subset];
      if (typeof range !== 'string') throw new Error(`няма unicode-range за ${pkg}/${subset}`);
      const file = `${pkg}-${subset}-${weight}-normal.woff2`;
      copyFileSync(join(base, 'files', file), join(out, file));
      rules.push(
        `@font-face{font-family:'${family}';font-style:normal;font-weight:${weight};font-display:swap;` +
          `src:url(./${file}) format('woff2');unicode-range:${range.trim()}}`,
      );
    }
  }
  copyFileSync(join(base, 'LICENSE'), join(out, `${pkg}-OFL.txt`));
}
writeFileSync(join(out, 'fonts.css'), `${rules.join('\n')}\n`);
// Приложението (views/partials/app-head.ejs): `optional` — шрифтът, който не е дошъл за ~100 ms, не
// сменя вече нарисувания текст. Със `swap` лентата се пренарежда и съдържанието скача 44 px (CLS 0,254 на
// мобилен при студен кеш — Скоростника, 16.11.2026); от втората страница шрифтът е в кеша. Витрината
// остава със `swap` + preload (views/partials/site-head.ejs) — там текстът иначе би останал резервен.
writeFileSync(
  join(out, 'fonts-app.css'),
  `${rules.map((rule) => rule.replace('font-display:swap', 'font-display:optional')).join('\n')}\n`,
);
console.log(`fonts: ${rules.length} лица → public/fonts/`);
