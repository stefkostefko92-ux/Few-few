/*
 * Облик „Гилош“: розетата на героя, гилошните ленти и печатите на веригата — всичко е <canvas>, чертан от
 * геометрия (хипо- и епитрохоиди), без картинки и без SVG. Цветовете са от токените на страницата
 * (--intaglio, --tq), затова светлата и тъмната тема се пречертават сами.
 *
 *   canvas[data-rose]   data-hash (SHA-256 на примерния документ) + data-no (номерът) → розета с микропечат
 *   canvas.ribbon       гилошна лента (украса)
 *   canvas.seal         data-h (отпечатък) → печат, различен за всеки хеш
 *
 * Розетата се „рисува“ ~1,5 с при зареждане; при prefers-reduced-motion е нарисувана веднага и не се движи.
 * Без този файл страницата е пълна — платната са украса (aria-hidden или role=img с описание).
 */
(() => {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const token = (name, el) =>
    getComputedStyle(el || root)
      .getPropertyValue(name)
      .trim();
  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const ease = (t) => {
    t = Math.max(0, Math.min(1, t));
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const fit = (canvas) => {
    const rect = canvas.getBoundingClientRect();
    const d = dpr();
    const w = Math.round(rect.width * d);
    const h = Math.round(rect.height * d);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, d };
  };

  // Хипотрохоида ('h') и епитрохоида ('e'), нормирани до единичен радиус.
  const curve = (kind, R, r, d, N) => {
    const T = (Math.PI * 2 * r) / gcd(R, r);
    const p = new Float32Array(N * 2);
    let m = 0;
    for (let i = 0; i < N; i++) {
      const t = (T * i) / (N - 1);
      let x;
      let y;
      if (kind === 'h') {
        const k = (R - r) / r;
        x = (R - r) * Math.cos(t) + d * Math.cos(k * t);
        y = (R - r) * Math.sin(t) - d * Math.sin(k * t);
      } else {
        const k = (R + r) / r;
        x = (R + r) * Math.cos(t) - d * Math.cos(k * t);
        y = (R + r) * Math.sin(t) - d * Math.sin(k * t);
      }
      p[2 * i] = x;
      p[2 * i + 1] = y;
      m = Math.max(m, Math.hypot(x, y));
    }
    for (let i = 0; i < p.length; i++) p[i] /= m;
    return p;
  };
  // [вид, R, r, d, мащаб, вторичен цвят]
  const SET = [
    ['h', 72, 31, 52, 0.88, 0],
    ['h', 72, 29, 50, 0.86, 1],
    ['h', 60, 23, 40, 0.84, 0],
    ['e', 30, 11, 22, 0.7, 1],
    ['h', 48, 17, 36, 0.6, 0],
    ['e', 24, 7, 16, 0.46, 1],
    ['h', 36, 11, 26, 0.34, 0],
    ['h', 30, 7, 22, 0.2, 1],
  ];
  const CURVES = SET.map((s) => ({ p: curve(s[0], s[1], s[2], s[3], 7000), s: s[4], c: s[5] }));

  // Микротекст по окръжност: повтаря низа, докато обиколката се напълни; `sweep` — дял от кръга (0–1).
  const arcText = (x, cx, cy, rad, str, font, color, sweep) => {
    x.save();
    x.font = font;
    x.fillStyle = color;
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    const circ = 2 * Math.PI * rad;
    const one = x.measureText(str).width || 1;
    let s = '';
    for (let i = 0, n = Math.max(1, Math.round(circ / one)); i < n; i++) s += str;
    const extra = (circ - x.measureText(s).width) / s.length;
    const limit = -Math.PI / 2 + sweep * Math.PI * 2;
    let a = -Math.PI / 2;
    for (let j = 0; j < s.length; j++) {
      const cw = x.measureText(s[j]).width + extra;
      const mid = a + cw / 2 / rad;
      if (mid > limit) break;
      x.save();
      x.translate(cx, cy);
      x.rotate(mid + Math.PI / 2);
      x.fillText(s[j], 0, -rad);
      x.restore();
      a += cw / rad;
    }
    x.restore();
  };
  const rings = (x, cx, cy, R, list, color, lw, sweep) => {
    x.strokeStyle = color;
    x.lineWidth = lw;
    list.forEach((f) => {
      x.beginPath();
      x.arc(cx, cy, R * f, -Math.PI / 2, -Math.PI / 2 + sweep * Math.PI * 2);
      x.stroke();
    });
  };

  const drawRose = (canvas, p, mt) => {
    const f = fit(canvas);
    if (!f.w) return;
    const x = canvas.getContext('2d');
    const S = f.w;
    const cx = S / 2;
    const R = S / 2;
    const hash = canvas.dataset.hash || '';
    const no = canvas.dataset.no || '';
    const brand = canvas.dataset.brand || '';
    x.clearRect(0, 0, S, S);
    const c1 = token('--intaglio');
    const c2 = token('--tq');
    const lw = Math.max(0.55, (S / 980) * 1.0);
    rings(x, cx, cx, R, [0.995, 0.975, 0.935, 0.895], c1, lw * 1.1, Math.min(1, mt * 1.4));
    rings(x, cx, cx, R, [0.862], c2, lw, Math.min(1, mt * 1.4));
    const fs = Math.max(4.4 * f.d * 0.9, S * 0.0098);
    const font = `600 ${fs}px 'Sofia Sans', sans-serif`;
    arcText(x, cx, cx, R * 0.953, `${hash}  `, font, c1, mt);
    arcText(x, cx, cx, R * 0.913, `№${no}  ${brand}  `, font, c2, mt);
    x.globalAlpha = 0.62;
    const n = CURVES.length;
    for (let i = 0; i < n; i++) {
      const q = ease((p - i * 0.06) / (1 - 0.06 * (n - 1)));
      if (q <= 0) continue;
      const cv = CURVES[i];
      const pts = cv.p;
      const cnt = Math.max(2, Math.floor(q * (pts.length / 2)));
      const sc = R * 0.97 * cv.s;
      x.strokeStyle = cv.c ? c2 : c1;
      x.lineWidth = lw * (cv.c ? 0.9 : 1);
      x.beginPath();
      x.moveTo(cx + pts[0] * sc, cx + pts[1] * sc);
      for (let k = 1; k < cnt; k++) x.lineTo(cx + pts[2 * k] * sc, cx + pts[2 * k + 1] * sc);
      x.stroke();
    }
    x.globalAlpha = 1;
    x.strokeStyle = c1;
    x.lineWidth = lw;
    for (let m = 1; m <= 3; m++) {
      x.beginPath();
      x.arc(cx, cx, R * 0.024 * m, 0, Math.PI * 2);
      x.stroke();
    }
  };

  // Лента: шест синусоиди с фаза π/3 и две гранични линии.
  const drawRibbon = (canvas) => {
    const f = fit(canvas);
    if (!f.w) return;
    const x = canvas.getContext('2d');
    const { w, h, d } = f;
    x.clearRect(0, 0, w, h);
    const A = h / 2 - 1.6 * d;
    const per = h * 2.1;
    const c1 = token('--intaglio');
    const c2 = token('--tq');
    x.lineWidth = 0.8 * d;
    for (let j = 0; j < 6; j++) {
      x.strokeStyle = j % 2 ? c2 : c1;
      x.beginPath();
      const ph = (j * Math.PI) / 3;
      const amp = A * (j % 3 === 2 ? 0.62 : 1);
      for (let px = 0; px <= w; px += 1) {
        const y = h / 2 + amp * Math.sin((px / per) * Math.PI * 2 + ph);
        if (px) x.lineTo(px, y);
        else x.moveTo(px, y);
      }
      x.stroke();
    }
    x.strokeStyle = c1;
    x.lineWidth = d;
    x.beginPath();
    x.moveTo(0, 0.5 * d);
    x.lineTo(w, 0.5 * d);
    x.moveTo(0, h - 0.5 * d);
    x.lineTo(w, h - 0.5 * d);
    x.stroke();
  };

  // Печат: две окръжности и три криви, избрани от първите байтове на отпечатъка.
  const drawSeal = (canvas) => {
    const f = fit(canvas);
    if (!f.w) return;
    const x = canvas.getContext('2d');
    const S = f.w;
    const hex = canvas.dataset.h || '';
    const b = [];
    for (let i = 0; i < 16; i++) b.push(parseInt(hex.substr(i * 2, 2), 16) || 0);
    x.clearRect(0, 0, S, S);
    const c1 = token('--intaglio', canvas);
    const c2 = token('--tq', canvas);
    const R = S / 2;
    const lw = Math.max(0.6, S / 150);
    x.strokeStyle = c1;
    x.lineWidth = lw;
    [0.97, 0.9].forEach((r) => {
      x.beginPath();
      x.arc(R, R, R * r, 0, 7);
      x.stroke();
    });
    x.globalAlpha = 0.8;
    const sets = [
      ['h', [60, 48, 72][b[0] % 3], [23, 17, 29, 31][b[1] % 4], [40, 36, 52][b[2] % 3], 0.84, 0],
      ['h', [48, 60, 72][b[3] % 3], [13, 17, 19, 23][b[4] % 4], [30, 34, 40][b[5] % 3], 0.8, 1],
      ['e', [24, 30, 36][b[6] % 3], [7, 11, 5][b[7] % 3], [14, 18, 22][b[8] % 3], 0.5, 0],
    ];
    sets.forEach((s) => {
      const p = curve(s[0], s[1], s[2], s[3], 3500);
      const sc = R * 0.84 * s[4];
      x.strokeStyle = s[5] ? c2 : c1;
      x.lineWidth = lw * 0.75;
      x.beginPath();
      for (let k = 0; k < p.length / 2; k++) {
        const X = R + p[2 * k] * sc;
        const Y = R + p[2 * k + 1] * sc;
        if (k) x.lineTo(X, Y);
        else x.moveTo(X, Y);
      }
      x.stroke();
    });
    x.globalAlpha = 1;
  };

  // Вход, регистрация, нова парола: тънка лента най-горе в картата (без да се пипат изгледите).
  if (document.body.classList.contains('guest')) {
    document.querySelectorAll('main > section.narrow').forEach((card) => {
      if (card.querySelector('canvas.ribbon')) return;
      const strip = document.createElement('canvas');
      strip.className = 'ribbon';
      strip.setAttribute('aria-hidden', 'true');
      card.insertBefore(strip, card.firstChild);
    });
  }

  const rose = document.querySelector('canvas[data-rose]');
  let roseDone = false;
  let raf = 0;
  const roseStatic = () => {
    roseDone = true;
    cancelAnimationFrame(raf);
    if (rose) drawRose(rose, 1, 1);
  };
  const roseRun = () => {
    if (!rose) return;
    if (reduce.matches) {
      roseStatic();
      return;
    }
    let t0 = 0;
    const tick = (now) => {
      if (!t0) t0 = now;
      const p = (now - t0) / 1550;
      if (p >= 1) {
        roseStatic();
        return;
      }
      drawRose(rose, p, ease((p - 0.25) / 0.75));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  };

  // Лентите и печатите се чертаят, когато наближат екрана (Скоростника, 16.12.2026: чертането на всички при
  // зареждане беше основната част от TBT на началната страница); после — при смяна на размера или темата.
  const seen = new Set();
  const draw = (c) => {
    if (c === rose) {
      if (roseDone) drawRose(rose, 1, 1);
    } else if (c.classList.contains('ribbon')) drawRibbon(c);
    else drawSeal(c);
  };
  const drawAll = () => seen.forEach(draw);
  const canvases = document.querySelectorAll('canvas.ribbon, canvas.seal, canvas[data-rose]');
  const io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (!entry.isIntersecting || seen.has(entry.target)) continue;
              seen.add(entry.target);
              draw(entry.target);
            }
          },
          { rootMargin: '300px 0px' },
        )
      : null;
  // Първото известие на ResizeObserver идва веднага за всяко платно — пропуска се (чертае го IntersectionObserver).
  const sizes = new WeakMap();
  const ro =
    'ResizeObserver' in window
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            const size = `${entry.contentRect.width}x${entry.contentRect.height}`;
            const before = sizes.get(entry.target);
            sizes.set(entry.target, size);
            if (before !== undefined && before !== size && seen.has(entry.target))
              draw(entry.target);
          }
        })
      : null;
  canvases.forEach((c) => {
    if (io) io.observe(c);
    else seen.add(c);
    if (ro) ro.observe(c);
  });
  if (!io) drawAll();
  if (!ro) addEventListener('resize', drawAll);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawAll);

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    roseRun();
  };
  const faces =
    document.fonts && document.fonts.load
      ? Promise.all([document.fonts.load("600 10px 'Sofia Sans'")])
      : Promise.resolve();
  faces.then(() => document.fonts.ready).then(start, start);
  setTimeout(start, 1800);
  reduce.addEventListener('change', () => {
    if (reduce.matches) roseStatic();
  });
})();
