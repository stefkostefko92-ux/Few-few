// „Ядрото" (v3.0): сървърът като предмет. Кадърът е рендер от Blender (art/scene.py),
// но светлините са живи: всяка група светлина е отделен слой, а шейдърът ги боядисва
// по алармите и ги събира. Затова тревогата осветява пода и съседите си наистина.
//
// Показателите са в самия предмет: трите пръстена от диоди на ядрото са CPU, памет и
// диск; по кабелите тече трафикът. Местата са истински бутони отгоре — сцената е
// ускорител, не единствената навигация (рейлът и докът са винаги там).
//
// Чистите функции горе се пазят от test/core3d.test.js; рисуването се гледа в браузър.
import { el, fmtBytes, plural } from './ui.js';
import { t } from './i18n.js';
import { VIEWS } from './core3d-data.js';

const HUB_IDS = ['pulse', 'work', 'release', 'data', 'defense', 'analysis', 'control']; // редът на слоевете в art/pack.py
// --ok, --warn, --danger от style.css в линейна светлина (същите числа са в art/pack.py).
export const TINT = { ok: [0.078, 0.768, 0.381], warn: [1.0, 0.521, 0.051], danger: [1.0, 0.107, 0.156] };
const GAIN = { ok: 1.35, warn: 1.7, danger: 1.9 };
const BLIND = { tint: [0.3, 0.36, 0.33], gain: 0.35 }; // „не знам": угаснало сиво, никога мента
const PIN_H = 34;

export const viewFor = (w) => (w <= 620 ? 'tall' : 'wide');

// Кадърът се побира цял и стои в средата; празното отстрани е за показанията.
export function frameOf(W, H) {
  const view = viewFor(W);
  const { w, h } = VIEWS[view];
  const k = Math.min(W / w, H / h);
  return { view, x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k };
}

// Трите предни възела носят етикета под цокъла, другите — над предмета: отдолу им има
// друг възел или самото ядро. И винаги цял вътре в кадъра, и на най-тесния телефон.
const FRONT = new Set(['work', 'analysis', 'control']);
export function placePins(widths, f, W, H) {
  const out = {};
  for (const [id, w] of Object.entries(widths)) {
    const p = VIEWS[f.view].pins[id];
    const half = Math.min(W / 2, w / 2 + 2);
    out[id] = {
      x: Math.min(W - half, Math.max(half, f.x + p.x * f.w)),
      y: FRONT.has(id)
        ? Math.min(H - PIN_H - 2, f.y + (p.y + (f.view === 'tall' ? 0.055 : 0.085)) * f.h)
        : Math.max(2, f.y + p.top * f.h - PIN_H + 8),
    };
  }
  return out;
}

// Показанията стоят вляво от сцената само ако не закриват най-левия етикет.
export const HUD_W = 200;
export const hudFits = (left) => left >= HUD_W + 12;

// Алармите → светлина по хъб. null = алармите не отговориха.
export function lightsOf(states) {
  return Object.fromEntries(HUB_IDS.map((id) => {
    if (!states) return [id, BLIND];
    const s = states[id]?.sev || 'ok';
    return [id, { tint: TINT[s], gain: GAIN[s] }];
  }));
}

const unit = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);

// Пробата → дялове 0..1. Типът се проверява: `null / 100` е 0, а „не знам" не е нула.
export function gaugesOf(snap) {
  const m = snap?.mem;
  const disks = (snap?.disks || []).map((d) => d.usePercent).filter((x) => typeof x === 'number');
  const n = snap?.net;
  return {
    cpu: typeof snap?.cpuPct === 'number' ? unit(snap.cpuPct / 100) : null,
    mem: typeof m?.used === 'number' && m.total > 0 ? unit(m.used / m.total) : null,
    disk: disks.length ? unit(Math.max(...disks) / 100) : null,
    net: typeof n?.rxBps === 'number' ? n.rxBps + (n.txBps || 0) : null,
  };
}

// Същите прагове като лентите в панела: над 85% внимание, над 95% опасност.
export function ledsOf(v) {
  if (v == null) return { v: 0, tint: TINT.ok };
  return { v: v > 0 ? Math.max(1 / 36, v) : 0, tint: v > 0.95 ? TINT.danger : v > 0.85 ? TINT.warn : TINT.ok };
}

const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uKey, uLight, uFx, uDepth;
uniform vec2 uRes, uGrid, uShift; uniform vec4 uFrame;
uniform vec3 uTint[8]; uniform float uGain[8];
uniform vec3 uLedTint[3]; uniform float uLed[3]; uniform float uT, uFlow, uBeat;
out vec4 o;
vec3 dec(vec3 v){ return v * v * 2.0; }                                   // записът е корен от светлината × 0.5
vec3 tone(vec3 x){ x *= 1.25; return pow(clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.), vec3(1./2.2)); }
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 uv = (p - uFrame.xy) / uFrame.zw;
  vec3 bg = vec3(3., 11., 8.) / 255.;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) { o = vec4(bg, 1.); return; }
  vec2 q = clamp(uv + uShift * (texture(uDepth, uv).r - .45), .002, .998);
  vec3 fx = texture(uFx, q).rgb;                                         // фаза · маска · вид, умножени по маската
  float m = fx.g, ph = 0.; int kind = 0;
  if (m > .03) { ph = fx.r / m; kind = int(fx.b / m * 16. + .5); }
  vec3 x = dec(texture(uKey, q).rgb);
  for (int i = 0; i < 8; i++) {
    vec2 cell = vec2(float(i % int(uGrid.x)), float(i / int(uGrid.x)));
    float l = dec(vec3(texture(uLight, (cell + q) / uGrid).r)).r;
    vec3 c = l * uTint[i] * uGain[i];
    if (kind > 0 && i == max(0, kind - 4)) {
      vec3 d = c;
      if (kind <= 3) {                                                   // пръстенът се чете отпред: ляво 0 → дясно 100%
        float v = ph < .25 ? .5 + ph * 2. : ph > .75 ? (ph - .75) * 2. : 1. - (ph - .25) * 2.;
        d = v <= uLed[kind - 1] ? l * uLedTint[kind - 1] * uGain[0] * 1.5 : c * .07;
      } else if (kind == 4) d = c * (.55 + 1.2 * pow(.5 + .5 * cos(6.2832 * (ph * 3. - uT * uBeat)), 4.));
      else d = c * (.4 + 3. * uFlow * pow(.5 + .5 * cos(6.2832 * (ph * 2. - uT * .55)), 10.));
      c = mix(c, d, clamp(m, 0., 1.));
    }
    x += c;
  }
  vec2 c = pow(abs(uv - .5) * 2., vec2(3.));                              // мека елипса, не правоъгълник
  vec3 col = mix(tone(x), bg, smoothstep(.62, 1., c.x + c.y));
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(col + (n - .5) / 255., 1.);                                   // срещу ивиците в тъмното
}`;

function software(gl) {
  const x = gl.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|softpipe|lavapipe|software|microsoft basic render/i.test(String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)));
}

export function mountCore(host, { hubs, states = null, alerts = null, snap = null, onPick } = {}) {
  const stage = el('div', { class: 'core-stage' });
  const still = el('img', { class: 'core-still', alt: '' });
  const cv = el('canvas', { 'aria-hidden': 'true' });
  stage.append(still, cv);

  const pins = new Map();
  for (const h of hubs) {
    const n = el('span', { class: 'n' });
    const pin = el('button', { class: 'pin', title: h.q, onclick: () => onPick?.(h.id) }, [el('span', { class: 'mk', 'aria-hidden': 'true' }), el('span', { text: h.label }), n]);
    pins.set(h.id, { pin, n });
    stage.appendChild(pin);
  }

  // Показанията: редът е като пръстените на ядрото, отгоре надолу.
  const rows = {};
  const hud = el('div', { class: 'core-hud' });
  for (const [k, label] of [['disk', 'Диск'], ['mem', 'Памет'], ['cpu', 'CPU']]) {
    const v = el('b', {});
    const s = el('span', { class: 'sub' });
    const b = el('i', { class: 'leds', 'aria-hidden': 'true' });
    rows[k] = { v, s, b };
    hud.appendChild(el('div', { class: 'read' }, [el('span', { class: 'k', text: label }), v, b, s]));
  }
  const word = el('b', {});
  const sub = el('span', {});
  const status = el('div', { class: 'core-status' }, [word, sub]);
  host.append(status, stage, hud);

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(pointer: fine)').matches;
  let gl = null, U = null, prog = null, tex = null, texView = '', loading = '', soft = false;
  let T = 0, visible = true, dead = false, timer = 0, last = 0;
  let aim = [0, 0], shift = [0, 0];

  function init() {
    try { gl = cv.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }); } catch { gl = null; }
    if (!gl) return;
    soft = software(gl);
    prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { gl = null; return; }
    U = new Proxy({}, { get: (o, k) => (o[k] ??= gl.getUniformLocation(prog, k)) });
    gl.useProgram(prog);
    ['uKey', 'uLight', 'uFx', 'uDepth'].forEach((n, i) => gl.uniform1i(U[n], i));
  }

  const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  async function load(view) {
    if (loading === view) return;
    loading = view;
    cv.classList.remove('on'); // старите слоеве са за друг кадър: дотогава стои готовият
    still.src = `/core/${view}-still.webp`;
    if (!gl) return;
    try {
      const imgs = await Promise.all(['key', 'light', 'fx', 'depth'].map((n) => image(`/core/${view}-${n}.webp`)));
      if (dead || loading !== view || !gl) return;
      tex?.forEach((x) => gl.deleteTexture(x));
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      tex = imgs.map((im, i) => {
        const x = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, x);
        const one = i === 1 || i === 3; // светлините и дълбочината са сиви: един канал, четвърт памет
        gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : gl.RGB8, one ? gl.RED : gl.RGB, gl.UNSIGNED_BYTE, im);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        return x;
      });
      texView = view;
      cv.classList.add('on');
      kick();
    } catch {
      if (loading === view) loading = ''; // остава готовият кадър; следващото подреждане опитва пак
    }
  }

  function draw() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!gl || !tex || !W || !H || viewFor(W) !== texView) return;
    const dpr = soft ? 1 : Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    const f = frameOf(W, H), v = VIEWS[f.view], g = gaugesOf(snap), L = lightsOf(states);
    gl.uniform2f(U.uRes, w, h);
    gl.uniform4f(U.uFrame, f.x * dpr, f.y * dpr, f.w * dpr, f.h * dpr);
    gl.uniform2f(U.uGrid, v.cols, v.rows);
    gl.uniform2f(U.uShift, shift[0], shift[1]);
    // Критичното диша бавно (под 0.3 Hz) — вижда се, без да мига.
    const breath = calm ? 1 : 1 + 0.16 * Math.sin(T * 1.7);
    const all = [states ? { tint: TINT.ok, gain: GAIN.ok } : BLIND, ...HUB_IDS.map((id) => L[id])];
    gl.uniform3fv(U['uTint[0]'], all.flatMap((x) => x.tint));
    gl.uniform1fv(U['uGain[0]'], all.map((x) => x.gain * (x.tint === TINT.danger ? breath : 1)));
    const leds = [g.cpu, g.mem, g.disk].map(ledsOf);
    gl.uniform3fv(U['uLedTint[0]'], leds.flatMap((x) => x.tint));
    gl.uniform1fv(U['uLed[0]'], leds.map((x) => x.v));
    gl.uniform1f(U.uT, T);
    gl.uniform1f(U.uBeat, 0.25 + 0.9 * (g.cpu ?? 0));
    gl.uniform1f(U.uFlow, g.net == null ? 0 : Math.min(1, 0.25 + Math.log10(1 + g.net / 1000) / 5));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Без видеокарта и при намалено движение — само при нови данни.
  const lively = () => !calm && !soft && visible && !document.hidden;
  function loop(now) {
    timer = 0;
    if (dead || !lively()) return;
    if (now - last > 38) {
      T += Math.min(0.1, (now - last) / 1000);
      last = now;
      for (const i of [0, 1]) shift[i] += (aim[i] - shift[i]) * 0.12;
      draw();
    }
    timer = requestAnimationFrame(loop);
  }
  function kick() {
    if (dead || !visible || document.hidden) return; // при връщане рисуват наблюдателите
    if (!lively()) { draw(); return; }
    if (!timer) { last = performance.now(); draw(); timer = requestAnimationFrame(loop); }
  }

  function layout() {
    const W = stage.clientWidth, H = stage.clientHeight;
    if (!W || !H || dead) return;
    const f = frameOf(W, H);
    load(f.view);
    const at = placePins(Object.fromEntries([...pins].map(([id, { pin }]) => [id, pin.offsetWidth])), f, W, H);
    for (const [id, { pin }] of pins) { pin.style.left = `${at[id].x.toFixed(1)}px`; pin.style.top = `${at[id].y.toFixed(1)}px`; }
    hud.hidden = !hudFits(at.pulse.x - pins.get('pulse').pin.offsetWidth / 2);
  }

  function paint() {
    host.classList.toggle('blind', !states); // готовият кадър е ментов: без отговор угасва и той
    for (const [id, { pin, n }] of pins) {
      const s = states?.[id];
      pin.dataset.sev = states ? s?.sev || 'ok' : 'blind';
      n.textContent = s?.sev ? String(s.n) : '';
    }
    const g = gaugesOf(snap);
    for (const k of ['cpu', 'mem', 'disk']) {
      rows[k].v.textContent = g[k] == null ? '—' : `${Math.round(g[k] * 100)}%`;
      rows[k].b.style.setProperty('--v', `${Math.round((g[k] ?? 0) * 100)}%`);
      rows[k].b.dataset.level = g[k] > 0.95 ? 'bad' : g[k] > 0.85 ? 'warn' : 'ok';
    }
    // Цял процент при 16 GB изглежда замръзнал — байтовете мърдат с всяка проба.
    rows.mem.s.textContent = g.mem == null ? '' : `${fmtBytes(snap?.mem?.used)} / ${fmtBytes(snap.mem.total)}`;
    const crit = (alerts || []).filter((a) => a.severity === 'critical').length;
    const warn = (alerts || []).filter((a) => a.severity === 'warning').length;
    status.dataset.sev = alerts == null ? 'blind' : crit ? 'danger' : warn ? 'warn' : 'ok';
    word.textContent = alerts === undefined ? '…' : alerts === null ? '?' : t(crit ? 'критично' : warn ? 'внимание' : 'спокойно');
    sub.textContent = alerts === undefined ? t('чакам алармите') : alerts === null ? t('алармите не отговориха') : crit || warn
      ? [crit && t(plural(crit, 'критична', 'критични')), warn && t(plural(warn, 'предупреждение', 'предупреждения'))].filter(Boolean).join(' · ')
      : t('Без активни аларми');
    layout();
  }

  const onLost = (e) => { e.preventDefault(); gl = null; tex = null; cv.classList.remove('on'); }; // остава готовият кадър
  cv.addEventListener('webglcontextlost', onLost);
  const onMove = (e) => { const r = stage.getBoundingClientRect(); aim = [-0.012 * ((e.clientX - r.left) / r.width - 0.5), -0.008 * ((e.clientY - r.top) / r.height - 0.5)]; };
  const onLeave = () => { aim = [0, 0]; };
  if (fine && !calm) { host.addEventListener('pointermove', onMove); host.addEventListener('pointerleave', onLeave); }
  const io = new IntersectionObserver((es) => { visible = es.at(-1).isIntersecting; if (visible) kick(); });
  io.observe(host);
  const ro = new ResizeObserver(() => { layout(); if (!timer) draw(); });
  ro.observe(stage);
  const onVis = () => !document.hidden && kick();
  document.addEventListener('visibilitychange', onVis);
  document.fonts?.ready.then(() => layout()); // шрифтът идва по-късно и сменя ширината на етикетите

  init();
  paint();

  return {
    update(next) {
      if ('states' in next) states = next.states;
      if ('alerts' in next) alerts = next.alerts;
      if ('snap' in next) snap = next.snap;
      paint();
      kick();
    },
    destroy() {
      dead = true;
      cv.classList.remove('on');
      if (timer) cancelAnimationFrame(timer);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      cv.removeEventListener('webglcontextlost', onLost);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
