// Галактиката на паметта — e2e в реален Chromium с истинския модел (билд dist-test, за да
// напълним паметта бързо през отметки). Проверява: SW смята звезди и съзвездия, „Моята
// памет“ ги рисува, темите стават отделни съзвездия, ?q= осветява резултатите, само
// страниците на разширението могат да я поискат, reduced-motion → без движение.
import { chromium } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startServer, makeChecker, PORT } from './lib.mjs';

const { check, finish } = makeChecker();
const EXT = path.resolve(import.meta.dirname, '..', 'dist-test');
const TOPICS = {
  Recipes: [
    'Lentil soup recipe',
    'Sourdough bread recipe',
    'Pizza dough recipe',
    'Chicken curry recipe',
    'Banana bread recipe',
    'Tomato pasta sauce recipe',
  ],
  Hiking: [
    'Rila seven lakes hiking trail',
    'Mont Blanc hiking trail stages',
    'Dolomites hiking trail hut to hut',
    'Pirin hiking trail Vihren',
    'Patagonia hiking trail W trek',
    'Alps hiking trail guide',
  ],
  Code: [
    'JavaScript async functions',
    'JavaScript closures explained',
    'JavaScript array methods',
    'JavaScript modules import export',
    'JavaScript event loop',
    'JavaScript promises in depth',
  ],
};

const server = await startServer({});
const launch = (reducedMotion) =>
  chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'deja-galaxy-')), {
    headless: true,
    executablePath: process.env.DEJA_CHROME,
    reducedMotion,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });

async function fill(ctx) {
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const page = await ctx.newPage();
  await page.goto(`chrome-extension://${id}/search.html`);
  if (process.env.DEJA_MODEL_MIRROR) {
    await page.evaluate(
      (p) => chrome.storage.local.set({ settings: { modelHost: `http://localhost:${p}/` } }),
      PORT,
    );
  }
  await page.evaluate(async (topics) => {
    for (const [folder, titles] of Object.entries(topics)) {
      const f = await chrome.bookmarks.create({ parentId: '1', title: folder });
      let i = 0;
      for (const title of titles) {
        await chrome.bookmarks.create({
          parentId: f.id,
          title,
          url: `https://${folder.toLowerCase()}.example.com/${i++}`,
        });
      }
    }
  }, TOPICS);
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'deja:bookmarks:enable' }));
  for (let i = 0; i < 240; i++) {
    const st = await page.evaluate(() => chrome.storage.local.get('bookmarkSync'));
    if (st.bookmarkSync?.state === 'done') break;
    await page.waitForTimeout(500);
  }
  return { id, page };
}

const ctx = await launch('no-preference');
const { id, page } = await fill(ctx);
const g = (await page.evaluate(() => chrome.runtime.sendMessage({ type: 'deja:galaxy' }))).result;
check(
  'SW: 18 звезди с координати',
  g.points.length === 18 && g.points.every((p) => Number.isFinite(p.x + p.y + p.z)),
);
const clusterOf = (prefix) =>
  new Set(g.points.filter((p) => p.urlKey.startsWith(`https://${prefix}`)).map((p) => p.c));
const groups = ['recipes', 'hiking', 'code'].map(clusterOf);
check(
  'съзвездия: всяка тема е в едно съзвездие',
  groups.every((s) => s.size === 1),
);
check('съзвездия: трите теми са различни', new Set(groups.map((s) => [...s][0])).size === 3);
check(
  'съзвездия: имената идват от заглавията',
  ['recipe', 'hiking', 'javascript'].every((w) => g.clusters.some((c) => c.label.includes(w))),
);

const mem = await ctx.newPage();
await mem.goto(`chrome-extension://${id}/memory.html`);
await mem.waitForTimeout(2400);
const lit = () =>
  mem.evaluate(() => {
    const c = document.querySelector('.galaxy-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) n += d[i]; // обща яркост, не брой пиксели
    return n;
  });
check(
  '„Моята памет“: картата е нарисувана (брояч + светещи пиксели)',
  (await mem.textContent('.galaxy-count')) === '18' && (await lit()) > 100000,
);
check(
  'достъпност: картата има описание за екранен четец',
  /18/.test((await mem.getAttribute('.galaxy-canvas', 'aria-label')) || ''),
);

// филтърът отгоре осветява и в галактиката: само 6-те звезди за „javascript“
await mem.fill('#filter', 'javascript');
await mem.waitForTimeout(300);
check(
  'филтър: светят само съвпадащите звезди (6 от 18)',
  (await mem.getAttribute('.galaxy-canvas', 'data-lit')) === '6',
);
await mem.fill('#filter', '');
await mem.waitForTimeout(300);
check(
  'филтър изчистен: светят всички',
  (await mem.getAttribute('.galaxy-canvas', 'data-lit')) === '18',
);

// търсене по смисъл → ?q= → фокус върху резултатите
const focused = await ctx.newPage();
await focused.goto(
  `chrome-extension://${id}/memory.html?q=${encodeURIComponent('how to bake bread at home')}`,
);
await focused.waitForSelector('#galaxyFocus:not([hidden])', { timeout: 60000 });
check(
  '?q=: етикетът „Звездите на …“ се показва',
  (await focused.textContent('#galaxyFocus')).includes('bake bread'),
);
await focused.click('#galaxyFocus .chip');
check('„Покажи всички“ маха фокуса', await focused.$eval('#galaxyFocus', (n) => n.hidden));

// само страниците на разширението могат да поискат картата (sender-gate)
const web = await ctx.newPage();
await web.goto(`http://localhost:${PORT}/nope`).catch(() => {});
const fromWeb = await web.evaluate(
  () => typeof chrome !== 'undefined' && !!chrome.runtime?.sendMessage,
);
check('уеб страница няма достъп до chrome.runtime на Déjà', !fromWeb);
await ctx.close();

// reduced-motion: картата е статична (два кадъра един след друг са еднакви)
const calm = await launch('reduce');
const { id: id2 } = await fill(calm);
const still = await calm.newPage();
await still.goto(`chrome-extension://${id2}/memory.html`);
await still.waitForTimeout(1200);
const frame = () => still.evaluate(() => document.querySelector('.galaxy-canvas').toDataURL());
const a = await frame();
await still.waitForTimeout(900);
check('reduced-motion: галактиката не се върти сама', a === (await frame()));
await calm.close();

server.close();
finish();
