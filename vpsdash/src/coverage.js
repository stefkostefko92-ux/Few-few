// Кои живи сайтове панелът НЕ следи.
//
// Секцията „Уеб сървър" изброяваше ФАЙЛОВЕТЕ във `sites-available` — вярно и
// почти безполезно, защото не отговаряше на въпроса, който има значение: за кой
// от тези сайтове ще разбера, ако падне? Панел с 14 vhost-а и 3 health проверки
// изглежда точно като панел с 14 покрити сайта — зелено навсякъде, защото за
// останалите 11 просто няма кой да пита.
//
// Това е същата доктрина като при портовете и бекъпа: тихото НЕПОКРИТИЕ е
// по-опасно от видимия проблем. Липсващата проверка не гърми никога — тя просто
// мълчи, докато клиентът не се обади.
//
// Разборът е нарочно ГРУБ и това е съзнателно: nginx конфигът е пълноценен език
// с `include`, променливи и map блокове. Тук не се строи парсер — вадят се
// `server_name` редовете и толкова. Ако някой домейн бъде пропуснат, резултатът е
// „предлагаме по-малко", не „твърдим покритие, каквото няма".
import { currentProbes } from './probefix.js';
import fs from 'node:fs';
import path from 'node:path';

// Пътищата на живата машина. Изнесени в обект, за да могат тестовете да подадат
// СВОИ — иначе тестът твърди нещо за МАШИНАТА, на която върви, вместо за кода.
// Точно това ни счупи CI-я: `ubuntu-latest` на GitHub носи инсталиран nginx,
// значи `/etc/nginx/sites-enabled` СЪЩЕСТВУВА там и „нито един четим източник"
// беше верно локално, но невярно в CI. Тестът минаваше на една машина и падаше
// на друга, без нищо в кода да се е променило. (07.08.2026)
export const DEFAULT_SOURCES = {
  nginx: '/etc/nginx/sites-enabled',
  caddy: '/etc/caddy/sites',
};

// Имена, които НЕ са домейн: заместващият знак на nginx, локалните и IP адресите.
// Пуснем ли ги нататък, панелът предлага да следи „_" — и човек спира да чете
// списъка, което е по-лошо от липсващия списък.
const NOT_A_DOMAIN = /^(_|localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/;

// `server_name a.com www.a.com;` → ['a.com', 'www.a.com']. Коментарите се режат
// ПРЕДИ разбора: `# server_name старото.com;` не е жив сайт.
export function parseServerNames(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^server_name\s+([^;]+);/);
    if (!m) continue;
    for (const name of m[1].split(/\s+/)) {
      const n = name.trim().toLowerCase();
      if (!n || NOT_A_DOMAIN.test(n)) continue;
      if (!/^[a-z0-9.*-]+\.[a-z]{2,}$/.test(n)) continue;
      out.push(n);
    }
  }
  return [...new Set(out)];
}

// Caddy: домейнът е самият начален ред на блока (`example.com {`).
export function parseCaddyNames(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = line.match(/^([a-z0-9.,\s*-]+?)\s*\{$/i);
    if (!m) continue;
    for (const name of m[1].split(/[,\s]+/)) {
      const n = name.trim().toLowerCase();
      if (!n || NOT_A_DOMAIN.test(n)) continue;
      if (!/^[a-z0-9.*-]+\.[a-z]{2,}$/.test(n)) continue;
      out.push(n);
    }
  }
  return [...new Set(out)];
}

// `www.a.com` и `a.com` са ЕДИН сайт. Без тази нормализация панелът предлага да
// следиш два пъти едно и също и списъкът губи доверие.
export function canonical(domain) {
  return String(domain || '').toLowerCase().replace(/^www\./, '').replace(/^\*\./, '');
}

// Кои домейни вече са покрити: от health проверките (по URL или по име) и от
// следените за изтичане домейни.
export function coveredDomains(cfg) {
  const set = new Set();
  for (const h of cfg?.healthChecks || []) {
    if (h?.url) {
      try {
        const host = new URL(h.url).hostname;
        if (host && !NOT_A_DOMAIN.test(host)) set.add(canonical(host));
      } catch {
        /* невалиден URL в конфига — не чупи проверката */
      }
    }
    // Health проверка към 127.0.0.1 НЕ покрива домейна: тя мери дали процесът е
    // жив, не дали светът стига до него (изтекъл сертификат, счупен vhost, ufw).
    // Затова името се брои само ако прилича на домейн.
    if (h?.name && /\.[a-z]{2,}$/i.test(h.name)) set.add(canonical(h.name));
  }
  for (const d of cfg?.watchDomains || []) {
    const name = typeof d === 'string' ? d : d?.domain || d?.name;
    if (name) set.add(canonical(name));
  }
  return set;
}

// Защо резултатът носи и СЪСТОЯНИЕТО на четенето: „нула сайта" има три много
// различни причини — няма такъв уеб сървър на машината, папката не се чете
// (права), или сървърът наистина няма нито един сайт. Първите две са „не знам",
// третата е „наред". Смесени в едно число, панелът успокоява точно когато не
// бива: жив сайт извън наблюдение изглежда като липса на сайтове.
export function readSource(dir) {
  try {
    fs.readdirSync(dir);
    return 'read';
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return 'missing';
    return 'denied';
  }
}

function readDirFiles(dir) {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.startsWith('.')) continue;
    const full = path.join(dir, e);
    try {
      const st = fs.statSync(full); // statSync следва symlink — sites-enabled са точно такива
      if (!st.isFile() || st.size > 2 * 1024 * 1024) continue;
      out.push({ file: e, text: fs.readFileSync(full, 'utf8') });
    } catch {
      /* счупен symlink — пропускаме */
    }
  }
  return out;
}

// Само ВКЛЮЧЕНИТЕ сайтове (`sites-enabled`). Файл в `sites-available` без връзка
// не се сервира от никого — да предлагаме проверка за него е чист шум.
export function siteCoverage(cfg, sourceDirs = DEFAULT_SOURCES) {
  const covered = coveredDomains(cfg);
  const sites = [];
  for (const { file, text } of readDirFiles(sourceDirs.nginx)) {
    for (const d of parseServerNames(text)) sites.push({ domain: d, file, server: 'nginx' });
  }
  for (const { file, text } of readDirFiles(sourceDirs.caddy)) {
    for (const d of parseCaddyNames(text)) sites.push({ domain: d, file, server: 'caddy' });
  }

  // Групираме по каноничен домейн: `a.com` и `www.a.com` са един ред.
  const byCanon = new Map();
  for (const s of sites) {
    const key = canonical(s.domain);
    if (!byCanon.has(key)) byCanon.set(key, { domain: key, aliases: [], file: s.file, server: s.server, watched: covered.has(key) });
    const rec = byCanon.get(key);
    if (s.domain !== key && !rec.aliases.includes(s.domain)) rec.aliases.push(s.domain);
  }

  const all = [...byCanon.values()].sort((a, b) => a.domain.localeCompare(b.domain));
  const sources = { nginx: readSource(sourceDirs.nginx), caddy: readSource(sourceDirs.caddy) };
  // Нито един четим източник → казваме „не знам", вместо „нула сайта".
  // Отказан достъп е ОТДЕЛНО от липсващ: първото е проблем за оправяне
  // (панелът върви без права), второто е нормално (няма такъв уеб сървър).
  const denied = Object.entries(sources).filter(([, v]) => v === 'denied').map(([k]) => k);
  const unknown = !Object.values(sources).includes('read');
  return {
    total: all.length,
    watched: all.filter((s) => s.watched).length,
    unwatched: all.filter((s) => !s.watched),
    sites: all,
    sources,
    denied,
    unknown,
  };
}

// Добавянето на проверка е ОБИКНОВЕНА настройка, не мутация на системата: пише
// се ред в `healthChecks`, който панелът после чука. Затова минава без sudo — но
// през същата валидация като всичко останало.
export function healthCheckFor(domain) {
  const d = canonical(domain);
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) {
    throw Object.assign(new Error(`Невалиден домейн: ${String(domain).slice(0, 60)}`), { status: 400 });
  }
  // През същата поправка като записаните проби: Wings отговаря 401 на „/“ винаги.
  return currentProbes([{ name: d, url: `https://${d}/`, expectStatus: 200 }])[0];
}
