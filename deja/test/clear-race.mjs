// Déjà: „Изчисти паметта“ и „Забрави“ по време на индексиране (прегледът на Кодаджията, #559).
// Опашката (`pending`) и вече започнатото индексиране не бива да връщат изтритото: след clear
// паметта остава празна, а забравена страница не се появява наново.
import { launchWithExtension, makeChecker } from './lib.mjs';

const { context, extId } = await launchWithExtension();
const { check, finish } = makeChecker();

const page = await context.newPage();
await page.goto(`chrome-extension://${extId}/search.html`);
const send = (msg) => page.evaluate((m) => chrome.runtime.sendMessage(m), msg);
const text = (n) =>
  `Страница ${n}: натриево-йонните батерии са по-евтини от литиевите и не ползват кобалт. `.repeat(12);
const stats = async () => (await send({ type: 'deja:stats' }))?.result?.pages ?? -1;
const pending = () => page.evaluate(async () => Object.keys((await chrome.storage.local.get('pending')).pending || {}).length);

// 1) три страници в опашката, веднага след това — изчистване
for (const n of [1, 2, 3]) {
  await send({ type: 'deja:page', url: `https://example.org/p${n}`, title: `p${n}`, text: text(n), lang: 'bg' });
}
await send({ type: 'deja:clear' });
check('след изчистване опашката е празна', (await pending()) === 0);
await page.waitForTimeout(45000); // достатъчно, за да довърши започнатото индексиране (моделът се зарежда)
check('изчистването не се връща от започнатото индексиране', (await stats()) === 0);

// 2) „Забрави“ по време на индексиране на същата страница
await send({ type: 'deja:page', url: 'https://example.org/f', title: 'f', text: text('f'), lang: 'bg' });
await send({ type: 'deja:forget-url', url: 'https://example.org/f' });
check('забравената страница е махната и от опашката', (await pending()) === 0);
await page.waitForTimeout(30000);
check('забравената страница не се появява наново', (await stats()) === 0);

await context.close();
finish();
