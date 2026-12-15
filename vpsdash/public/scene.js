// Сцената зад панела (v1.20) — жицата между изгледа („Реактор" / „Нощен град")
// и самия панел: живите числа, алармите, HUD-ът, местата → хъб, отвореният панел
// и дозирането на кадрите.
//
// Защо така:
//  · Сцената е УСКОРИТЕЛ. Рейлът, табовете и Ctrl K вършат същото; без WebGL2
//    или при загубен контекст панелът пада на „Топокарта", никога на празен екран.
//  · Кадрите се дозират: 30/с на сцената, 12/с зад отворен панел, 0 зад панел
//    на телефон и при скрит раздел; при `prefers-reduced-motion` — само кадър
//    при нови данни. Иначе вечен rAF гори батерията на телефона точно когато
//    човек отваря панела, защото нещо гори.
//  · „Не знам" не е нула: без проба HUD-ът казва „—", без аларми — „?".
import { el, plural, fmtBps, fmtBytes } from './ui.js';
import { t } from './i18n.js';
import { sceneLoad, alertLevel, isSoftwareRenderer } from './looks.js';
import { mountReactor } from './scene-reactor.js';
import { mountCity } from './scene-city.js';

const MOUNT = { reactor: mountReactor, city: mountCity };
const words = (sev, n) => t(plural(n, sev === 'danger' ? 'критична' : 'предупреждение', sev === 'danger' ? 'критични' : 'предупреждения'));

// { webgl2, software } — пробата освобождава контекста веднага.
export function glInfo() {
  try {
    const g = document.createElement('canvas').getContext('webgl2');
    if (!g) return { webgl2: false, software: false };
    const ext = g.getExtension('WEBGL_debug_renderer_info');
    const name = (ext && g.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || g.getParameter(g.RENDERER);
    g.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, software: isSoftwareRenderer(name) };
  } catch {
    return { webgl2: false, software: false };
  }
}

// → контролер или null (сцената не тръгна — викащият пада на „Топокарта").
export function startScene(look, host, { hubs, onPick, openFeed, nodeName, onLost, lowPower = false }) {
  host.innerHTML = '';
  host.dataset.look = look;
  let sc = null;
  try {
    sc = MOUNT[look]?.(host, { hubs, onPick, onLost, lowPower }) || null;
  } catch (e) {
    console.warn('Сцената не тръгна —', e.message);
  }
  if (!sc) {
    host.innerHTML = '';
    return null;
  }
  host.hidden = false;

  // ── HUD ──
  const big = el('span', { class: 'sc-big-n', raw: '—' });
  const reads = {};
  const readRow = (k, label) => {
    const bar = el('b');
    const v = el('span', { class: 'v', raw: '—' });
    reads[k] = { bar, v };
    return [el('span', { text: label }), el('i', {}, [bar]), v];
  };
  const host$ = el('b', { raw: nodeName() });
  const hud = el('div', { class: 'sc-hud' }, look === 'reactor'
    ? [
        el('div', { class: 'sc-host' }, [host$, el('span', { raw: ' · ' }), el('span', { text: 'ядро' })]),
        el('div', { class: 'sc-big' }, [big, el('small', { raw: '% CPU' })]),
        el('div', { class: 'sc-reads' }, [...readRow('mem', 'Памет'), ...readRow('disk', 'Диск'), ...readRow('rx', 'Мрежа')]),
      ]
    : [
        el('div', { class: 'sc-host' }, [host$]),
        el('div', { class: 'sc-title', text: 'Градът е машината' }),
        el('p', { class: 'sc-legend', text: 'Квартал = хъб · кула = секция · височина = активност · улици = трафик' }),
      ]);
  const stWord = el('b');
  const stSub = el('span');
  const status = el('div', { class: 'sc-state', role: 'status' }, [stWord, stSub]);
  const tickIn = el('div', { class: 'sc-tick-in' });
  const ticker = el('div', { class: 'sc-ticker', hidden: true }, [tickIn]);
  host.append(hud, status, ticker);
  if (look === 'city') host.append(el('div', { class: 'sc-help', text: 'влачи — завърти · квартал — отвори' }));

  let snap = null, alerts = null, states = {}, panel = false, focus = null, sectionIdx = -1, lastTick = '';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;

  function paintHud() {
    const m = sceneLoad(snap);
    big.textContent = m.cpu == null ? '—' : String(Math.round(m.cpu * 100));
    const set = (k, v, txt) => { if (!reads[k]) return; reads[k].bar.style.width = v == null ? '0' : `${Math.round(v * 100)}%`; reads[k].v.textContent = txt; };
    // Цял процент при 16 GB е „замръзнал“ — байтовете мърдат с всяка проба.
    set('mem', m.mem, m.mem == null ? '—' : `${Math.round(m.mem * 100)}% · ${fmtBytes(snap?.mem?.used)}`);
    set('disk', m.disk, m.disk == null ? '—' : `${Math.round(m.disk * 100)}%`);
    set('rx', m.rx == null ? null : Math.min(1, m.rx / 2e6), m.rx == null ? '—' : fmtBps(m.rx));
    host$.textContent = nodeName();
    const lvl = alertLevel(alerts);
    status.dataset.l = lvl ?? '';
    stWord.textContent = lvl == null ? '?' : t(lvl === 2 ? 'критично' : lvl === 1 ? 'внимание' : 'спокойно');
    const crit = (alerts || []).filter((a) => a.severity === 'critical').length;
    const warn = (alerts || []).filter((a) => a.severity === 'warning').length;
    stSub.textContent = lvl == null ? t('алармите не отговориха') : !crit && !warn ? t('Без активни аларми') : [crit && words('danger', crit), warn && words('warn', warn)].filter(Boolean).join(' · ');
    // Лентата тече само когато има какво да каже — и се пренарежда само при
    // промяна (иначе анимацията започва отначало при всяка проба).
    const items = (alerts || []).filter((a) => a.severity === 'critical' || a.severity === 'warning');
    const key = items.map((a) => a.key + a.severity).join('|');
    if (key !== lastTick) {
      lastTick = key;
      tickIn.innerHTML = '';
      for (let r = 0; r < 2; r++) for (const a of items) tickIn.append(el('span', { class: a.severity === 'critical' ? 'd' : 'w', raw: `${a.severity === 'critical' ? '■' : '▲'} ${t(a.title || a.key)}` }));
      ticker.hidden = !items.length;
    }
  }

  // Видимата част: без рейла, горната лента, лентата, дока и отворения панел.
  const region = { x0: 0, y0: 0, x1: 1, y1: 1 };
  let regionInit = false;
  function targetRegion() {
    const W = host.clientWidth, H = host.clientHeight;
    const narrow = W <= 820;
    const r = { x0: narrow ? 0 : 64, y0: 0, x1: W, y1: H };
    const top = document.querySelector('.topbar')?.getBoundingClientRect();
    const main = document.querySelector('.main')?.getBoundingClientRect();
    if (panel && !narrow && main) { r.x1 = Math.max(r.x0 + 200, main.left); r.y0 = 0; }
    else r.y0 = top ? top.bottom + 8 : 70;
    // HUD-ът е над сцената, не върху нея (табелите иначе падат върху числата).
    if (!panel) r.y0 = Math.max(r.y0, hud.getBoundingClientRect().bottom + 6);
    const dock = narrow ? document.getElementById('dock')?.getBoundingClientRect() : null;
    if (dock?.height) r.y1 = Math.min(r.y1, dock.top);
    if (!ticker.hidden) r.y1 -= ticker.offsetHeight;
    return r;
  }

  let tt = 0, last = performance.now(), raf = 0, dead = false;
  function draw(dt) {
    const tr = targetRegion();
    const k = !regionInit || !dt ? 1 : Math.min(1, dt * 4);
    for (const key of ['x0', 'y0', 'x1', 'y1']) region[key] += (tr[key] - region[key]) * k;
    regionInit = true;
    const m = sceneLoad(snap);
    sc.frame({ t: tt, dt, region, panel, focus, sectionIdx, states, level: alertLevel(alerts), load: m.load, cpu: m.cpu, disk: m.disk, rx: m.rx, words, still: reduced });
  }
  let acc = 0;
  function loop(now) {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const narrow = host.clientWidth <= 820;
    // Без видеокарта: 8 кадъра/с и по-ниска резолюция — накъсано, но не гори.
    const fps = document.hidden || (panel && narrow) ? 0 : lowPower ? (panel ? 4 : 8) : panel ? 12 : coarse ? 24 : 30;
    if (fps) {
      acc += dt;
      if (acc >= 1 / fps - 0.004) {
        tt += acc;
        draw(acc);
        acc = 0;
      }
    }
    if (fps) raf = requestAnimationFrame(loop); // 0 кадъра/с → цикълът спира; kick() го буди
  }
  function kick() {
    if (dead) return;
    if (reduced) { draw(0); return; }
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }
  // Телефон зад отворен панел: един последен кадър, после тишина.
  function settle() { if (!reduced) draw(0.016); }

  const feed = openFeed((s) => { snap = s; paintHud(); if (reduced) draw(0); });
  const onVis = () => { if (!document.hidden) kick(); };
  const onResize = () => { regionInit = false; reduced ? draw(0) : kick(); };
  document.addEventListener('visibilitychange', onVis);
  addEventListener('resize', onResize);
  paintHud();
  requestAnimationFrame(() => { draw(0); kick(); });

  return {
    update(next) {
      if ('alerts' in next) alerts = next.alerts;
      if (next.states) states = next.states;
      paintHud();
      reduced ? draw(0) : kick();
    },
    setPanel(open, hubId = focus, idx = sectionIdx) {
      panel = open;
      focus = hubId;
      sectionIdx = idx;
      host.dataset.panel = open ? 'open' : 'closed';
      if (reduced) { regionInit = false; draw(0); return; }
      kick();
      if (open && host.clientWidth <= 820) setTimeout(settle, 450);
    },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      feed?.close?.();
      document.removeEventListener('visibilitychange', onVis);
      removeEventListener('resize', onResize);
      sc.destroy();
      host.innerHTML = '';
      host.hidden = true;
      delete host.dataset.look;
    },
  };
}
