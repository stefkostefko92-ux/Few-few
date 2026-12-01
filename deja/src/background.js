// Déjà — service worker: приема страници от content script-а, реже ги на
// парчета, праща ги за embedding в offscreen документа и ги пази в IndexedDB.
// Търсенето също минава оттук. Всичко е локално — нула мрежови заявки с данни
// на потребителя (единствено моделът се тегли еднократно от Hugging Face).

import { chunkText } from './lib/chunker.js';
import * as db from './lib/db.js';
import { getSettings, isDenied } from './lib/settings.js';
import { createBookmarkSync } from './bookmark-sync.js';
import { recordWin } from './lib/rate.js';
import { gateMessage } from './lib/sender-gate.js';
import { buildGalaxy, centroidOf } from './lib/galaxy-math.js';

const EMBED_BATCH = 8; // парчета на една заявка към offscreen — пази паметта
const TOP_PAGES = 10; // колко резултата връщаме
const RELATED_COUNT = 3; // „свързани спомени“ на страница
const MAX_INDEX_TRIES = 3; // опити на страница, преди да я зарежем (отровен запис)
const OFFSCREEN_IDLE_MIN = 10; // минути без embed → затваряме offscreen (~120MB RAM)
const RETENTION_ALARM = 'deja-retention';
const OFFSCREEN_GC_ALARM = 'deja-offscreen-gc';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const GALAXY_MAX = 4000; // най-новите N звезди — PCA + k-means остават под ~1 s

// --- offscreen документ (там живее моделът) ---

let creating = null;
// In-memory е безопасно: отвореният Port държи SW жив през целия embed —
// ако SW умре, няма in-flight embed за пазене.
let embedInFlight = 0;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  });
  if (contexts.length > 0) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: 'offscreen.html',
        reasons: ['WORKERS'],
        justification:
          'Локално изчисляване на embeddings с ONNX/WASM — съдържанието на страниците не напуска устройството.',
      })
      .catch((err) => {
        // при състезание между два extension контекста документът вече съществува
        if (!String(err).toLowerCase().includes('offscreen')) throw err;
      })
      .finally(() => {
        creating = null;
      });
  }
  await creating;
}

// Embed през дълготраен Port: отвореният порт държи SW жив, докато offscreen
// тегли модела/смята. Еднократен sendMessage НЕ ресетира idle-таймера на SW —
// при първото теглене (~120MB) SW умираше след 30 сек и заявката увисваше.
async function embed(texts) {
  await ensureOffscreen();
  const { modelHost } = await getSettings();
  embedInFlight++;
  try {
    return await new Promise((resolve, reject) => {
      const port = chrome.runtime.connect({ name: 'deja-embed' });
      let settled = false;
      port.onMessage.addListener((res) => {
        settled = true;
        port.disconnect();
        if (res?.ok) resolve(res.vectors.map((v) => new Float32Array(v)));
        else reject(new Error(res?.error || 'embed се провали без отговор'));
      });
      port.onDisconnect.addListener(() => {
        if (!settled) {
          reject(new Error(chrome.runtime.lastError?.message || 'портът към offscreen се затвори'));
        }
      });
      port.postMessage({ texts, modelHost: modelHost || null });
    });
  } finally {
    embedInFlight--;
    // idle часовникът на GC-то тръгва СЛЕД работата, не в началото ѝ
    chrome.storage.local.set({ lastEmbedAt: Date.now() });
  }
}

// --- индексиране ---

function urlKeyOf(url) {
  const u = new URL(url);
  u.hash = '';
  return u.href.replace(/\/$/, '');
}

// FNV-1a — бърз недекриптографски хеш, стига ни за „смени ли се съдържанието“
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

// Поколения на паметта: „Изчисти“ вдига общото, „Забрави“ — това на ключа. Започнато индексиране
// проверява преди всеки запис и не връща изтритото (прегледът на Кодаджията, #559).
let memoryEpoch = 0;
const forgetEpoch = new Map();
const keyEpochOf = (urlKey) => forgetEpoch.get(urlKey) || 0;

async function indexPage({ url, title, text, lang, urlKey: explicitKey, tok }) {
  // поколенията — синхронно, преди първия await
  const urlKey = explicitKey || urlKeyOf(url);
  const epoch = memoryEpoch;
  const keyEpoch = keyEpochOf(urlKey);
  // Изтрито ли е междувременно? Поколенията хващат clear/forget след този момент, а липсващ запис
  // в опашката — и онези, дошли преди поколението да е прочетено ('gone'). По-нова версия на
  // страницата в опашката ('newer') само спира този запис — страницата НЕ се трие (знакът
  // „отметка“ живее в нея и новата версия го пренася).
  const stale = async () => {
    if (epoch !== memoryEpoch || keyEpoch !== keyEpochOf(urlKey)) return 'gone';
    if (!tok) return null;
    const { pending = {} } = await chrome.storage.local.get('pending');
    if (!pending[urlKey]) return 'gone';
    return pending[urlKey].tok === tok ? null : 'newer';
  };

  const settings = await getSettings();
  if (settings.paused) return;
  if (isDenied(url, settings.userDenylist)) return;
  const hash = fnv1a(text);
  const existing = await db.getPage(urlKey);
  if (existing && existing.hash === hash) return; // нищо ново за учене

  const chunks = chunkText(text);
  if (chunks.length === 0) return;

  const vectors = [];
  for (let i = 0; i < chunks.length; i += EMBED_BATCH) {
    const batch = chunks.slice(i, i + EMBED_BATCH);
    vectors.push(...(await embed(batch)));
  }

  if (await stale()) return; // изчистено или забравено, докато смятахме векторите
  const now = Date.now();
  await db.replacePage(urlKey, now, chunks, vectors);
  const why = await stale();
  if (why === 'gone') await db.deletePage(urlKey);
  if (why) return;
  await db.putPage({
    urlKey,
    title,
    hash,
    lang,
    time: now,
    chunkCount: chunks.length,
    dim: vectors[0]?.length || 0,
    // отметка, която най-после е прочетена: пълният текст замества заглавието,
    // но знакът „отметка“ (и папката ѝ) остава
    ...(existing?.bookmark ? { bookmark: existing.bookmark } : {}),
  });
  refreshBadge();
}

// --- устойчива опашка: чакащите страници живеят в chrome.storage.local,
// не в паметта на SW — рестарт по средата не губи нищо ---

// Всички мутации на `pending` минават през този лок с ПРЕСЕН прочит вътре —
// иначе дълго индексиране записва остаряло копие и изтрива междувременно
// пристигнали страници (read-modify-write конфликт).
let pendingLock = Promise.resolve();

function mutatePending(fn) {
  const run = pendingLock.then(async () => {
    const { pending = {} } = await chrome.storage.local.get('pending');
    fn(pending);
    await chrome.storage.local.set({ pending });
    return pending;
  });
  pendingLock = run.catch(() => {});
  return run;
}

function addPending(page) {
  return mutatePending((pending) => {
    // tok = самоличност на записа: drain-ът пипа записа само ако е СЪЩАТА
    // версия — иначе междувременно пристигнала v2 на страницата се затрива
    const key = page.urlKey || urlKeyOf(page.url);
    pending[key] = { ...page, tries: 0, tok: crypto.randomUUID() };
  });
}

let draining = false;

async function drainPending() {
  if (draining) return;
  draining = true;
  try {
    for (;;) {
      const { pending = {} } = await chrome.storage.local.get('pending');
      const key = Object.keys(pending)[0];
      if (!key) break;
      const item = pending[key];
      let failed = false;
      try {
        await indexPage(item);
      } catch (err) {
        console.warn('[Déjà] индексирането пропадна:', err);
        failed = true;
      }
      let keptForLater = false;
      await mutatePending((fresh) => {
        if (fresh[key]?.tok !== item.tok) return; // дошла е по-нова версия — не я пипай
        if (!failed) {
          delete fresh[key];
          return;
        }
        const tries = (fresh[key]?.tries || 0) + 1;
        if (tries >= MAX_INDEX_TRIES) delete fresh[key];
        else {
          fresh[key] = { ...item, tries }; // item носи същия tok
          keptForLater = true;
        }
      });
      // провалилата се страница остава за следващо събуждане — не въртим на място
      if (keptForLater) break;
    }
  } finally {
    draining = false;
  }
}

// SW се събуди (или се инсталира) — довърши недовършеното
drainPending();

// --- търсене ---

// Кратък дословен цитат от парчето → text fragment (#:~:text=) скача и
// маркира точния абзац в страницата.
function makeQuote(text) {
  const words = text.split(' ').filter(Boolean);
  return words.slice(0, 8).join(' ');
}

// dot product на заявката срещу всички редове на пакетиран страничен запис;
// връща най-добрия ред. Векторите са нормализирани → dot == косинус.
function bestRow(qvec, pv) {
  const { data, dim, count } = pv;
  let best = -Infinity;
  let bestPos = 0;
  for (let row = 0; row < count; row++) {
    const off = row * dim;
    let dot = 0;
    for (let i = 0; i < dim; i++) dot += data[off + i] * qvec[i];
    if (dot > best) {
      best = dot;
      bestPos = row;
    }
  }
  return { score: best, pos: bestPos };
}

async function search(query, minTime = 0) {
  const [qvec] = await embed([query]);

  // Един IDB запис на страница (пакетирани вектори) — групирането по
  // страница идва безплатно, а четенията са ~20× по-малко от чете-всяко-парче.
  const scored = [];
  await db.forEachPageVec((pv) => {
    if (!pv.data || pv.dim !== qvec.length) return; // друг модел/размерност
    if (minTime && pv.time && pv.time < minTime) return; // датов филтър
    const { score, pos } = bestRow(qvec, pv);
    scored.push({ urlKey: pv.urlKey, score, pos });
  });
  scored.sort((a, b) => b.score - a.score);

  const results = [];
  for (const s of scored.slice(0, TOP_PAGES)) {
    const [page, text] = await Promise.all([
      db.getPage(s.urlKey),
      db.getChunkText(s.urlKey, s.pos),
    ]);
    const isBookmark = page?.kind === 'bookmark';
    results.push({
      url: s.urlKey,
      title: page?.title || s.urlKey,
      // отметката не е прочетена — няма откъс за показване и абзац за скок
      snippet: isBookmark ? '' : text.slice(0, 260),
      passage: isBookmark ? '' : text, // цялото парче — за „Отговор от паметта ти“
      quote: isBookmark ? '' : makeQuote(text),
      score: Math.round(s.score * 100) / 100,
      time: page?.time || null,
      kind: isBookmark ? 'bookmark' : 'page',
      folder: page?.bookmark?.folder ?? null,
    });
  }
  return results;
}

// Кешът е в storage.session (оцелява рестарт на SW, изчезва със сесията) и се пази по
// „отпечатък“ на паметта: брой + най-новото време + сумата от времената (забравена или
// добавена страница сменя отпечатъка). 4000 звезди се смятат ~1–2 s — повторното отваряне е мигновено.
async function galaxy() {
  const all = await db.getAllPages();
  let newest = 0;
  let sum = 0;
  for (const p of all) {
    newest = Math.max(newest, p.time || 0);
    sum = (sum + (p.time || 0)) % 1e15;
  }
  const print = `${all.length}:${newest}:${sum}`;
  const { galaxyCache } = await chrome.storage.session.get('galaxyCache');
  if (galaxyCache?.print === print) return galaxyCache.data;
  const data = await computeGalaxy(all);
  await chrome.storage.session.set({ galaxyCache: { print, data } }).catch(() => {});
  return data;
}

async function computeGalaxy(all) {
  const meta = new Map(all.map((p) => [p.urlKey, p]));
  const pages = [];
  await db.forEachPageVec((pv) => {
    const page = meta.get(pv.urlKey);
    if (!page || !pv.count || !pv.data) return;
    pages.push({ urlKey: pv.urlKey, title: page.title, time: page.time, kind: page.kind, pv });
  });
  // по време, после по адрес — една и съща памет дава една и съща галактика при всяко отваряне
  pages.sort((a, b) => (b.time || 0) - (a.time || 0) || (a.urlKey < b.urlKey ? -1 : 1));
  const kept = pages.slice(0, GALAXY_MAX);
  const dim = kept[0]?.pv.dim;
  const usable = kept
    .filter((p) => p.pv.dim === dim)
    .map(({ pv, ...rest }) => ({ ...rest, vec: centroidOf(pv) }));
  return { ...buildGalaxy(usable), total: pages.length };
}

// „Свързани спомени“: центроидът на страницата срещу всички други страници.
async function related(urlKey) {
  const pv = await db.getPageVec(urlKey);
  if (!pv || !pv.count) return [];
  const { data, dim, count } = pv;
  const centroid = new Float32Array(dim);
  for (let row = 0; row < count; row++) {
    const off = row * dim;
    for (let i = 0; i < dim; i++) centroid[i] += data[off + i];
  }
  let norm = 0;
  for (let i = 0; i < dim; i++) norm += centroid[i] * centroid[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dim; i++) centroid[i] /= norm;

  const scored = [];
  await db.forEachPageVec((other) => {
    if (other.urlKey === urlKey || other.dim !== dim) return;
    const { score } = bestRow(centroid, other);
    scored.push({ urlKey: other.urlKey, score });
  });
  scored.sort((a, b) => b.score - a.score);

  const results = [];
  for (const s of scored.slice(0, RELATED_COUNT)) {
    const page = await db.getPage(s.urlKey);
    results.push({
      url: s.urlKey,
      title: page?.title || s.urlKey,
      score: Math.round(s.score * 100) / 100,
      time: page?.time || null,
      kind: page?.kind === 'bookmark' ? 'bookmark' : 'page',
    });
  }
  return results;
}

// --- съобщения ---

const handlers = {
  'deja:search': (msg) => search(msg.query, msg.minTime || 0),
  'deja:related': (msg) => related(msg.urlKey),
  'deja:stats': async () => ({ pages: await db.countPages() }),
  // Галактиката на паметта: 3D карта на прочетеното, подредено по смисъл (само от
  // страниците на разширението — sender-gate). Смята се тук, връщат се само координати.
  'deja:galaxy': () => galaxy(),
  // „Изчисти паметта“ трие всичко — вкл. отметките, и спира синхрона им
  // (иначе той би ги върнал при следващата промяна)
  'deja:clear': async () => {
    memoryEpoch++; // започнатото индексиране не записва
    await mutatePending((pending) => {
      for (const k of Object.keys(pending)) delete pending[k];
    });
    const { bookmarks } = await getSettings();
    if (bookmarks) await bookmarkSync.disable();
    await db.clearAll();
    refreshBadge();
  },
  'deja:memory:list': async () => {
    const pages = await db.getAllPages();
    pages.sort((a, b) => (b.time || 0) - (a.time || 0));
    return pages.map(({ urlKey, title, time, chunkCount, kind, bookmark }) => ({
      urlKey,
      title,
      time,
      chunkCount,
      kind: kind === 'bookmark' ? 'bookmark' : 'page',
      folder: bookmark?.folder ?? null,
    }));
  },
  'deja:memory:delete': async (msg) => {
    await forget(msg.urlKey);
  },
  // отметките: страницата първо е взела правото (жест на потребителя), после вика това
  'deja:bookmarks:enable': async () => {
    const granted = await chrome.permissions.contains({ permissions: ['bookmarks'] });
    if (!granted) throw new Error('bookmarks permission not granted');
    return bookmarkSync.enable();
  },
  'deja:bookmarks:disable': () => bookmarkSync.disable(),
  'deja:memory:export': () => db.exportAll(),
  'deja:memory:import': async (msg) => {
    const count = await db.importAll(msg.dump);
    refreshBadge();
    return count;
  },
  // content script-ът докладва активната страница (при фокус/показване) — без
  // "tabs" право; страничният панел чете това от storage.session
  'deja:active': async (msg) => {
    // Същият гейт като индексирането: пауза/denylist важат и за страничния
    // панел — банкова страница не бива да се появява там дори като заглавие.
    const settings = await getSettings();
    if (
      !/^https?:\/\//.test(msg.url || '') ||
      settings.paused ||
      isDenied(msg.url, settings.userDenylist)
    ) {
      await chrome.storage.session.remove('activeTab');
      return;
    }
    await chrome.storage.session.set({
      activeTab: { url: msg.url, title: msg.title || '', at: Date.now() },
    });
  },
  // последните N спомена — празното състояние на търсачката и панелът
  // (само прочетеното — отметка без прочит не е „спомен от последните дни“)
  'deja:recent': async (msg) => {
    const pages = (await db.getAllPages()).filter((p) => p.kind !== 'bookmark');
    pages.sort((a, b) => (b.time || 0) - (a.time || 0));
    return pages
      .slice(0, msg.limit || 8)
      .map(({ urlKey, title, time }) => ({ url: urlKey, title, time }));
  },
  // „какво съм чел по темата на ТАЗИ страница“: ако е индексирана — свързани по
  // центроид; иначе семантично търсене по заглавието ѝ
  'deja:context': async (msg) => {
    const urlKey = urlKeyOf(msg.url);
    const page = await db.getPage(urlKey);
    if (page) return { indexed: true, items: await related(urlKey) };
    const title = (msg.title || '').trim();
    if (title.length < 6) return { indexed: false, items: [] };
    const items = await search(title);
    return { indexed: false, items: items.filter((r) => r.url !== urlKey).slice(0, RELATED_COUNT) };
  },
  'deja:clip': (msg) => clipSelection(msg.url, msg.title, msg.text),
  'deja:forget-url': async (msg) => {
    await forget(urlKeyOf(msg.url));
  },
};

async function forget(urlKey) {
  forgetEpoch.set(urlKey, keyEpochOf(urlKey) + 1); // започнатото индексиране на ключа не записва
  await mutatePending((pending) => {
    delete pending[urlKey];
  });
  const page = await db.getPage(urlKey);
  await bookmarkSync.noteForgotten(page); // забравена отметка не се връща със синхрона
  await db.deletePage(urlKey);
  refreshBadge();
}

// --- отметките в паметта (по избор, optional_permissions: bookmarks) ---

const bookmarkSync = createBookmarkSync({ embed, urlKeyOf, onChange: () => refreshBadge() });
bookmarkSync.ensureListeners(); // синхронно, на най-горното ниво — иначе събитията не будят SW
bookmarkSync.resume();

chrome.permissions?.onAdded?.addListener(() => bookmarkSync.ensureListeners());
// правото е отнето от chrome://extensions → чисто изключване, като от настройките
chrome.permissions?.onRemoved?.addListener(async (removed) => {
  if (!removed.permissions?.includes('bookmarks')) return;
  if ((await getSettings()).bookmarks) bookmarkSync.disable();
});

// пауза свалена / denylist сменен → отметките се привеждат в съответствие
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = changes.settings.oldValue || {};
  const after = changes.settings.newValue || {};
  if (!after.bookmarks || !before.bookmarks) return; // enable/disable си имат свой път
  if (
    before.paused !== after.paused ||
    JSON.stringify(before.userDenylist) !== JSON.stringify(after.userDenylist)
  ) {
    bookmarkSync.reconcile();
  }
});

// „Запомни избрания текст“: откъсът става самостоятелен спомен със свой ключ
// (hash-ът в urlKey го отличава от самата страница; urlKeyOf го маха, затова
// ключът се подава готов на индексирането).
async function clipSelection(url, title, text) {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!/^https?:\/\//.test(url || '') || clean.length < 20) return { clipped: false };
  const clipKey = `${urlKeyOf(url)}#clip-${fnv1a(clean)}`;
  await addPending({ url, title: `✂ ${title || url}`, text: clean, lang: '', urlKey: clipKey });
  drainPending();
  return { clipped: true };
}

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  // подателят решава какво може (src/lib/sender-gate.js)
  const msg = gateMessage(raw, sender, chrome.runtime.id, chrome.runtime.getURL(''));
  if (!msg) return;

  if (msg.type === 'deja:page') {
    addPending(msg).then(drainPending);
    sendResponse({ ok: true });
    return;
  }
  const handler = handlers[msg.type];
  if (handler) {
    handler(msg)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-search') {
    chrome.tabs.create({ url: chrome.runtime.getURL('search.html') });
  }
  if (command === 'open-panel' && chrome.sidePanel && tab?.windowId != null) {
    chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  }
});

// --- контекстно меню: „Запомни избрания текст“ / „Забрави тази страница“ ---
// (Firefox: същото API под browser.menus/contextMenus — адаптерът го покрива)

const MENU_CLIP = 'deja-clip';
const MENU_FORGET = 'deja-forget';

function installMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_CLIP,
      title: chrome.i18n.getMessage('menuClip') || 'Déjà: remember selection',
      contexts: ['selection'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    });
    chrome.contextMenus.create({
      id: MENU_FORGET,
      title: chrome.i18n.getMessage('menuForget') || 'Déjà: forget this page',
      contexts: ['page'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    });
  });
}

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_CLIP) {
    clipSelection(info.pageUrl, tab?.title, info.selectionText);
  } else if (info.menuItemId === MENU_FORGET && info.pageUrl) {
    handlers['deja:forget-url']({ url: info.pageUrl });
  }
});

// --- omnibox: „dj как се гледат домати“ директно от адресната лента ---

const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`); // описанията са XML

chrome.omnibox.setDefaultSuggestion({
  description: chrome.i18n.getMessage('omniboxDefault') || 'Déjà',
});

// Живи подсказки: бърз substring мач по заглавия (без embed — трябва да е
// мигновено). Семантичното търсене остава за Enter на самата заявка.
chrome.omnibox.onInputChanged.addListener(async (text, suggest) => {
  const needle = text.trim().toLowerCase();
  if (needle.length < 2) return suggest([]);
  const pages = await db.getAllPages();
  const hits = pages
    .filter((p) => (p.title || '').toLowerCase().includes(needle))
    .sort((a, b) => (b.time || 0) - (a.time || 0))
    .slice(0, 4);
  suggest(
    hits.map((p) => ({
      content: p.urlKey, // Enter върху подсказката отваря директно страницата
      description: `${escapeXml(p.title || p.urlKey)} <dim>— ${escapeXml(p.urlKey)}</dim>`,
    })),
  );
});

chrome.omnibox.onInputEntered.addListener((text) => {
  const trimmed = text.trim();
  // избрана подсказка (content = URL) → директно към страницата
  const direct = /^https?:\/\//.test(trimmed);
  if (direct) recordWin(); // избрана подсказка — паметта намери страницата
  const url = direct
    ? trimmed
    : chrome.runtime.getURL('search.html') + '?q=' + encodeURIComponent(trimmed);
  chrome.tabs.create({ url });
});

// --- badge: колко страници помним (тихо напомняне, че паметта расте) ---

async function refreshBadge() {
  const pages = await db.countPages();
  await chrome.action.setBadgeBackgroundColor({ color: '#8b7cf6' });
  await chrome.action.setBadgeText({ text: pages > 0 ? String(pages) : '' });
}
refreshBadge();

// --- alarms: retention (дневно) + offscreen GC (на 5 мин) ---

function armAlarms() {
  chrome.alarms.create(RETENTION_ALARM, { periodInMinutes: 24 * 60 });
  chrome.alarms.create(OFFSCREEN_GC_ALARM, { periodInMinutes: 5 });
}

async function pruneByRetention() {
  const { retentionMonths } = await getSettings();
  if (!retentionMonths) return; // 0 = пази завинаги
  const pruned = await db.pruneOlderThan(Date.now() - retentionMonths * MONTH_MS);
  if (pruned > 0) console.info(`[Déjà] retention: изтрити ${pruned} стари страници`);
}

// Offscreen документ без AUDIO_PLAYBACK reason живее вечно → моделът държи
// ~120MB RAM. Затваряме го след бездействие; следващият embed го пресъздава.
async function closeIdleOffscreen() {
  if (embedInFlight > 0) return; // тече дълъг embed (напр. студено теглене на модела)
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  });
  if (contexts.length === 0) return;
  const { lastEmbedAt = 0, pending = {} } = await chrome.storage.local.get([
    'lastEmbedAt',
    'pending',
  ]);
  if (Object.keys(pending).length > 0) return; // има чакаща работа
  if (Date.now() - lastEmbedAt > OFFSCREEN_IDLE_MIN * 60_000) {
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}

// последната версия, променила какво Déjà вижда/пази (1.3.0: панелът вижда адреса
// и заглавието на активния таб; изрезки). ВДИГНИ я при всяка нова такава промяна.
// 1.5.0: по избор — заглавията и папките на отметките (право, поискано в момента).
const DATA_PRACTICES_VERSION = '1.5.0';

// a < b по semver тройка (липсващите части = 0)
function olderThan(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0;
  }
  return false;
}

chrome.runtime.onInstalled.addListener((details) => {
  armAlarms();
  installMenus();
  // панелът се отваря от popup-а/командата, не при всеки клик на иконата
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  if (details.reason === 'install') {
    chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
  } else if (details.reason === 'update') {
    // CWS (от 01.08.2026): промяна в практиките с данни се разкрива ПРОАКТИВНО
    // и след инсталация — welcome с бележката се отваря, само ако ъпдейтът прескача
    // такава промяна (чисто визуален ъпдейт не заслужава нов таб)
    const from = details.previousVersion || '0';
    const to = chrome.runtime.getManifest().version;
    if (olderThan(from, DATA_PRACTICES_VERSION)) {
      chrome.tabs.create({
        url: chrome.runtime.getURL(`welcome.html?update=${encodeURIComponent(to)}`),
      });
    }
  }
});
chrome.runtime.onStartup.addListener(() => {
  armAlarms();
  installMenus();
  pruneByRetention();
  bookmarkSync.reconcile(); // отметки, синхронизирани от друго устройство, докато браузърът спеше
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === RETENTION_ALARM) pruneByRetention();
  if (alarm.name === OFFSCREEN_GC_ALARM) closeIdleOffscreen();
});
