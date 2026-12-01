// Déjà — „Моята памет“: списък на запомнените страници, забравяне
// поединично, export/import на целия индекс. Доверието е функция.

import { applyI18n, t } from '../lib/i18n.js';
import { send } from '../lib/msg.js';
import { el, countLabel } from '../lib/dom.js';
import { initAmbient } from '../lib/ambient.js';
import { icon } from '../lib/icons.js';
import { mountGalaxy } from '../lib/galaxy.js';
import { getSettings } from '../lib/settings.js';

applyI18n();
const ambient = initAmbient();

const countEl = document.getElementById('count');
const listEl = document.getElementById('list');
const exportBtn = document.getElementById('export');
const importBtn = document.getElementById('import');
const importFile = document.getElementById('importFile');
const filterEl = document.getElementById('filter');
const kindsEl = document.getElementById('kinds');
const focusEl = document.getElementById('galaxyFocus');

// Галактиката на паметта: 3D карта на всичко запомнено, подредено по смисъл
const galaxy = mountGalaxy(document.getElementById('galaxy'), {
  el,
  t,
  onOpen: (urlKey) => window.open(urlKey, '_blank', 'noopener'),
});
document.querySelector('#galaxy .galaxy-title').id = 'galaxy-title';
getSettings().then((s) => galaxy.setAnimate(s.ambientMotion !== false));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) {
    galaxy.setAnimate(changes.settings.newValue?.ambientMotion !== false);
  }
});
let semanticFocus = null; // urlKey-ове от ?q= (търсене по смисъл) — имат предимство пред филтъра

async function loadGalaxy() {
  try {
    galaxy.setData(await send('deja:galaxy'));
    syncGalaxy();
  } catch (err) {
    console.warn('[Déjà] галактиката не се зареди:', err);
    /* паметта спи — галактиката ще се появи при следващото отваряне */
  }
}

// филтрите отгоре светят и в галактиката: заглавие/адрес/папка + прочетени/отметки
function syncGalaxy() {
  if (semanticFocus) return galaxy.highlight(semanticFocus);
  const needle = filterEl.value.trim().toLowerCase();
  if (!needle && activeKind === 0) return galaxy.highlight(null);
  galaxy.highlight(visiblePages().map((p) => p.urlKey));
}

// „Виж ги в галактиката“ от търсачката: memory.html?q=… → камерата лети до резултатите
async function focusFromQuery() {
  const q = new URLSearchParams(location.search).get('q');
  if (!q) return;
  try {
    const results = await send('deja:search', { query: q });
    semanticFocus = results.map((r) => r.url);
    galaxy.highlight(semanticFocus, { fly: true });
    const label = el('span', 'galaxy-focus-label', t('galaxyFocus', [q]));
    const all = el('button', 'chip', t('galaxyShowAll'));
    all.type = 'button';
    all.addEventListener('click', () => {
      semanticFocus = null;
      focusEl.hidden = true;
      history.replaceState(null, '', location.pathname);
      syncGalaxy();
    });
    focusEl.replaceChildren(label, all);
    focusEl.hidden = false;
  } catch {
    /* без фокус — галактиката остава цяла */
  }
}

let allPages = [];
// какво се показва: всички / само прочетени / само отметки
const KINDS = [
  { key: 'memoryFilterAll', test: () => true },
  { key: 'memoryFilterRead', test: (p) => p.kind !== 'bookmark' },
  { key: 'memoryFilterBookmarks', test: (p) => p.folder != null },
];
let activeKind = 0;

function renderKinds() {
  const hasBookmarks = allPages.some((p) => p.kind === 'bookmark' || p.folder != null);
  kindsEl.hidden = !hasBookmarks;
  if (!hasBookmarks) activeKind = 0;
  kindsEl.replaceChildren();
  KINDS.forEach((kind, i) => {
    const count = allPages.filter(kind.test).length;
    const chip = el(
      'button',
      'chip' + (i === activeKind ? ' active' : ''),
      `${t(kind.key)} · ${count}`,
    );
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(i === activeKind));
    chip.addEventListener('click', () => {
      activeKind = i;
      renderKinds();
      renderList();
      syncGalaxy();
    });
    kindsEl.append(chip);
  });
}

async function refresh() {
  allPages = await send('deja:memory:list');
  ambient.setMemories(allPages.length);
  renderKinds();
  renderStats();
  renderList();
}

// Мини-статистика: топ домейни — къде живее паметта ти (изцяло локално)
function renderStats() {
  const statsEl = document.getElementById('stats');
  statsEl.replaceChildren();
  if (allPages.length < 3) return;
  const byHost = new Map();
  for (const p of allPages) {
    try {
      const host = new URL(p.urlKey).hostname;
      byHost.set(host, (byHost.get(host) || 0) + 1);
    } catch {
      /* невалиден URL — прескачаме */
    }
  }
  const top = [...byHost.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const max = top[0]?.[1] || 1;
  for (const [host, count] of top) {
    const row = el('div', 'stat-row');
    const bar = el('div', 'stat-bar');
    bar.style.width = `${Math.round((count / max) * 140)}px`;
    // лентата живее в писта с фиксирана ширина — етикетите се подравняват в колона
    const track = el('div', 'stat-track');
    track.append(bar);
    row.append(track, el('span', 'stat-label', `${host} · ${count}`));
    statsEl.append(row);
  }
}

function visiblePages() {
  const needle = filterEl.value.trim().toLowerCase();
  return allPages
    .filter(KINDS[activeKind].test)
    .filter(
      (p) =>
        !needle ||
        (p.title || '').toLowerCase().includes(needle) ||
        p.urlKey.toLowerCase().includes(needle) ||
        (p.folder || '').toLowerCase().includes(needle),
    );
}

function renderList() {
  const pages = visiblePages();
  countEl.textContent = countLabel(pages.length, 'pagesInMemoryOne', 'pagesInMemory');
  listEl.replaceChildren();
  if (pages.length === 0) {
    listEl.append(el('p', 'empty', t('memoryEmpty')));
    return;
  }
  pages.forEach((page, i) => {
    const row = el('div', 'page-row');
    row.style.animationDelay = `${Math.min(i, 20) * 30}ms`;
    const info = el('div', 'info');
    const link = el('a', null, page.title || page.urlKey);
    link.href = page.urlKey;
    link.target = '_blank';
    link.rel = 'noopener';
    const dateKey = page.kind === 'bookmark' ? 'bmAddedOn' : 'readOn';
    const sub = el(
      'div',
      'sub',
      `${page.urlKey}${page.time ? ' · ' + t(dateKey, [new Date(page.time).toLocaleDateString()]) : ''}`,
    );
    info.append(link, sub);
    if (page.folder != null) {
      const tag = el('div', 'bm-tag');
      tag.append(icon('bookmark'), document.createTextNode(t('bmBadge')));
      if (page.folder) tag.append(el('span', 'bm-folder', page.folder));
      info.append(tag);
    }
    const forget = el('button', 'forget', t('memoryForget'));
    forget.addEventListener('click', async () => {
      await send('deja:memory:delete', { urlKey: page.urlKey });
      await refresh();
      loadGalaxy();
    });
    row.append(info, forget);
    listEl.append(row);
  });
}

exportBtn.addEventListener('click', async () => {
  const dump = await send('deja:memory:export');
  const blob = new Blob([JSON.stringify(dump)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `deja-memory-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

filterEl.addEventListener('input', () => {
  renderList();
  syncGalaxy();
});

importBtn.addEventListener('click', () => importFile.click());

importFile.addEventListener('change', async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  if (!confirm(t('memoryImportConfirm'))) return;
  try {
    const dump = JSON.parse(await file.text());
    await send('deja:memory:import', { dump });
    await refresh();
    loadGalaxy();
  } catch (err) {
    alert(t('statusError', [String(err?.message || err)]));
  } finally {
    importFile.value = '';
  }
});

refresh();
loadGalaxy().then(focusFromQuery);
