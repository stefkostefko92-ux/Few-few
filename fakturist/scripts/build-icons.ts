// Растеризира иконите (src/http/icons.ts) в PNG маски: public/img/ico/<име>.png (64×64, контур 1,75/24,
// прозрачен фон; цветът идва от CSS: mask-image + background-color: currentColor) и пише
// public/css/icons.css. Без SVG и без нови зависимости: чертае се с Path2D върху canvas в Chromium от
// средата (пакетът `playwright`, както в e2e тестовете). Пуска се ръчно при нова/сменена икона:
//   npx tsx scripts/build-icons.ts
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ICON_PATHS } from '../src/http/icons.js';
import { ROOT } from '../src/paths.js';

const SIZE = 64;
const require = createRequire('/usr/local/lib/node_modules_global/');
const { chromium } = require('playwright') as typeof import('playwright');

const dir = join(ROOT, 'public', 'img', 'ico');
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');
const rules: string[] = [];
for (const [name, d] of Object.entries(ICON_PATHS)) {
  const base64 = await page.evaluate(
    ([path, size]) => {
      const c = document.getElementById('c') as HTMLCanvasElement;
      c.width = size as number;
      c.height = size as number;
      const x = c.getContext('2d')!;
      x.clearRect(0, 0, c.width, c.height);
      x.scale((size as number) / 24, (size as number) / 24);
      x.strokeStyle = '#000';
      x.lineWidth = 1.75;
      x.lineCap = 'round';
      x.lineJoin = 'round';
      x.stroke(new Path2D(path as string));
      return c.toDataURL('image/png').split(',')[1]!;
    },
    [d, SIZE] as const,
  );
  writeFileSync(join(dir, `${name}.png`), Buffer.from(base64, 'base64'));
  rules.push(`.ico-${name} {\n  --ico: url('/img/ico/${name}.png');\n}`);
}
await browser.close();
const head = `/* Иконите — PNG маски. Генерира се от scripts/build-icons.ts; не се редактира на ръка. */
.ico {
  display: inline-block;
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  background-color: currentColor;
  -webkit-mask: var(--ico) center / contain no-repeat;
  mask: var(--ico) center / contain no-repeat;
}
`;
writeFileSync(join(ROOT, 'public', 'css', 'icons.css'), `${head}${rules.join('\n')}\n`);
console.log(`икони: ${Object.keys(ICON_PATHS).length} → public/img/ico/ и public/css/icons.css`);
