// Пробите за здраве, които са остарели — на ЕДНО място.
//
// „Следи този домейн" записва в конфига ЦЕЛИЯ списък, тоест и тогавашните
// подразбирания. Оттам насетне смяна в DEFAULTS не стига до тази машина: на живо
// (26.12.2026) три живи сайта вдигаха шест критични аларми седмици наред.
// Затова старият адрес се сменя при ЗАРЕЖДАНЕ. Съвпадението е точно (име и
// адрес): нещо, което човек е сложил сам, не се пипа.
const STALE = [
  { name: 'zabobovdol', from: 'http://127.0.0.1:80/', to: 'https://zabobovdol.carbonstealth.eu/api/health' },
  { name: 'vizitka', from: 'http://127.0.0.1:3100/', to: 'https://vizitka-bg.com/healthz' },
  { name: 'node-mc.carbonstealth.eu', from: 'https://node-mc.carbonstealth.eu/', to: 'https://node-mc.carbonstealth.eu/healthz' },
];

export function currentProbes(list) {
  if (!Array.isArray(list)) return list;
  return list.map((h) => {
    const hit = STALE.find((s) => s.name === h?.name && s.from === h?.url);
    return hit ? { ...h, url: hit.to } : h;
  });
}

// Пробата вижда порта на продукта само ако пита самата машина. При публичен
// адрес портът е 443 — общ за всички сайтове, не на този продукт.
export function isLocalProbe(url) {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
