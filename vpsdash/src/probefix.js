// Пробите за здраве, които са остарели — на ЕДНО място.
//
// „Следи този домейн" записва в конфига ЦЕЛИЯ списък, тоест и тогавашните
// подразбирания. Оттам насетне смяна в DEFAULTS не стига до тази машина: на живо
// (26.12.2026) три живи сайта вдигаха шест критични аларми седмици наред.
// Затова старият адрес се сменя при ЗАРЕЖДАНЕ. Съвпадението е точно (име и
// адрес): нещо, което човек е сложил сам, не се пипа.
import fs from 'node:fs';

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

// Качените продукти, които списъкът по подразбиране не знаеше: 12 от 22 не се
// следяха от никого. Знак, че продуктът е НА ТАЗИ машина, е неговата папка —
// проба към нещо некачено би била вечна аларма. Публичните адреси са проверени
// отвън на 26.12.2026; `auto` значи „сложена от панела": докато не мине поне
// веднъж, провалът ѝ е бележка, не авария (виж productChecks в alerts.js).
const S = '/opt/few-few/shared';
const KNOWN = [
  { name: 'panev', url: 'https://panevascensori.it/api/health', at: ['/opt/panev'] },
  { name: 'piuma', url: 'http://127.0.0.1:4310/health', at: [`${S}/piuma`] },
  { name: 'korpora', url: 'https://korpora.carbonstealth.eu/health', at: [`${S}/korpora`] },
  { name: 'rilievi', url: 'https://rilievi.carbonstealth.eu/health', at: [`${S}/rilievi`] },
  { name: 'fakturist', url: 'https://fakturist.carbonstealth.eu/health', at: [`${S}/fakturist`] },
  { name: 'semki', url: 'https://vps2.carbonstealth.eu/health', at: [`${S}/semki`] },
  { name: 'fivem', url: 'https://thraex.carbonstealth.eu/api/health', at: [`${S}/fivem`] },
  { name: 'linketto', url: 'https://piuma.carbonstealth.eu/api/health', at: [`${S}/linketto`] },
  { name: 'liftcon', url: 'http://127.0.0.1:4370/health', at: [`${S}/liftcon`, '/opt/liftcon'] },
  { name: 'chatchat', url: 'https://chatchat.carbonstealth.eu/healthz', at: [`${S}/chatchat`] },
  { name: 'erp-ascensori', url: 'http://127.0.0.1:3050/api/readyz', at: [`${S}/erp-ascensori`] },
  { name: 'rotta', url: 'https://rotta.carbonstealth.eu/health', at: [`${S}/rotta`] },
];
const siteOf = (url) => {
  try {
    const u = new URL(url);
    return isLocalProbe(url) ? `:${u.port}` : u.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

export function deployedProbes(list, exists = fs.existsSync) {
  if (!Array.isArray(list)) return list;
  const names = new Set(list.map((h) => h?.name));
  const sites = new Set(list.map((h) => siteOf(h?.url)).filter(Boolean));
  const extra = KNOWN.filter((k) => !names.has(k.name) && !sites.has(siteOf(k.url)) && k.at.some((p) => exists(p)));
  return [...list, ...extra.map(({ name, url }) => ({ name, url, auto: true }))];
}
