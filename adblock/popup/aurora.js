/* Течният фон зад стъклото: метабол петна в цветовете на състоянието, canvas 2D, без библиотека.
   Зарежда се СЛЕД първото рисуване (popup.js) — първият кадър е само CSS (body::before).
   Полето се смята на 1/3 разделителна способност (≈ 25 хил. пиксела) и се разтяга от CSS: меко, евтино, DPR няма значение.
   Нищо не мига: най-бързото движение е ~12 px/s, а яркостта на пиксел се променя бавно (период ≥ 20 s).
   - prefers-reduced-motion → един статичен кадър, без rAF;
   - document.hidden → цикълът спира; pagehide → край;
   - няма canvas 2D → нищо не се случва, остава CSS сиянието. */
(function () {
  "use strict";
  var cv = document.createElement("canvas");
  var ctx = cv.getContext && cv.getContext("2d", { alpha: true });
  if (!ctx) return;
  cv.id = "aurora";
  cv.setAttribute("aria-hidden", "true");
  document.body.appendChild(cv);

  var STEP = 3;                 // CSS пиксела на пиксел от полето
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var w = 0, h = 0, img = null, raf = 0, last = 0, t0 = 0, rtl = false;
  var running = false, acc = 6; // изминалите секунди се пазят при скриване — без скок на петната при връщане
  var pal = [[0, 229, 255], [0, 150, 200], [0, 70, 150]], gain = 1, lightTheme = false;

  // Петната: котва (дял от ширината/височината), радиус в px, бавен дрейф (амплитуда px, скорост rad/s), цвят от палитрата
  var B = [
    { x: 0.24, y: 0.14, r: 62, ax: 26, ay: 14, sx: 0.11, sy: 0.07, p: 0.0, c: 0 },
    { x: 0.84, y: 0.2, r: 46, ax: 20, ay: 24, sx: 0.08, sy: 0.12, p: 1.7, c: 1 },
    { x: 0.5, y: 0.42, r: 54, ax: 70, ay: 18, sx: 0.09, sy: 0.1, p: 3.1, c: 0 },
    { x: 0.1, y: 0.56, r: 52, ax: 24, ay: 30, sx: 0.07, sy: 0.09, p: 4.4, c: 2 },
    { x: 0.92, y: 0.62, r: 58, ax: 18, ay: 34, sx: 0.1, sy: 0.06, p: 2.2, c: 1 },
    { x: 0.3, y: 0.86, r: 56, ax: 60, ay: 14, sx: 0.06, sy: 0.11, p: 5.3, c: 0 },
    { x: 0.78, y: 0.94, r: 64, ax: 40, ay: 12, sx: 0.09, sy: 0.08, p: 0.9, c: 2 }
  ];

  function rgb(name, fallback) {
    var v = getComputedStyle(document.body).getPropertyValue(name).trim().split(/[\s,]+/).map(Number);
    return v.length === 3 && v.every(isFinite) ? v : fallback;
  }
  function readPalette() {
    pal = [rgb("--lq-1", [0, 229, 255]), rgb("--lq-2", [0, 150, 200]), rgb("--lq-3", [0, 70, 150])];
    var g = parseFloat(getComputedStyle(document.body).getPropertyValue("--lq-gain"));
    gain = isFinite(g) ? g : 1;
    lightTheme = document.documentElement.dataset.theme === "light";
    rtl = document.documentElement.dir === "rtl";
  }
  function size() {
    var W = Math.max(1, innerWidth), H = Math.max(1, innerHeight);
    var nw = Math.ceil(W / STEP), nh = Math.ceil(H / STEP);
    if (nw === w && nh === h) return;
    w = cv.width = nw; h = cv.height = nh;
    img = ctx.createImageData(w, h);
  }

  function draw(t) {
    if (!img) return;
    var d = img.data, n = B.length, px = new Array(n), py = new Array(n), r2 = new Array(n), i, x, y;
    var W = w * STEP, H = h * STEP;
    for (i = 0; i < n; i++) {
      var b = B[i];
      var bx = (rtl ? 1 - b.x : b.x) * W + Math.sin(t * b.sx + b.p) * b.ax;
      var by = b.y * H + Math.cos(t * b.sy + b.p * 1.3) * b.ay;
      px[i] = bx / STEP; py[i] = by / STEP;
      var br = b.r * (1 + 0.07 * Math.sin(t * 0.13 + b.p)) / STEP; // „диша“ бавно
      r2[i] = br * br;
    }
    var o = 0;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        var f = 0, cr = 0, cg = 0, cb = 0;
        for (i = 0; i < n; i++) {
          var dx = x - px[i], dy = y - py[i];
          var k = r2[i] / (dx * dx + dy * dy + 1);
          f += k;
          var c = pal[B[i].c];
          cr += c[0] * k; cg += c[1] * k; cb += c[2] * k;
        }
        var inv = 1 / f;
        cr *= inv; cg *= inv; cb *= inv;
        // меко сияние + плътно тяло на капката + светла контурна линия по границата й (f = 1)
        var glow = Math.min(f * 0.34, 0.5);
        var s = (f - 0.82) / 0.36; s = s < 0 ? 0 : s > 1 ? 1 : s; s = s * s * (3 - 2 * s);
        var e = (f - 1) / 0.07, edge = Math.exp(-e * e);
        var a = glow * 0.6 + s * 0.55;
        var m = edge * 0.35; // към бяло-цианово по ръба
        cr += (210 - cr) * m; cg += (252 - cg) * m; cb += (255 - cb) * m;
        a = (a + edge * 0.22) * gain;
        d[o++] = cr; d[o++] = cg; d[o++] = cb; d[o++] = a > 1 ? 255 : a * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  function clock(now) { return running ? acc + (now - t0) / 1000 : acc; }
  function frame(now) {
    raf = 0;
    if (!running || document.hidden) return;
    if (now - last >= 33) { last = now; draw(clock(now)); }
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (still || running || document.hidden) return;
    running = true; t0 = performance.now(); last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (!running) return;
    acc = clock(performance.now()); running = false;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  function refresh() { readPalette(); size(); draw(clock(performance.now())); }

  readPalette(); size(); draw(6);
  document.documentElement.classList.add("aurora-on");
  addEventListener("resize", refresh, { passive: true });
  // състоянието (protected/paused/off) и темата сменят палитрата чрез CSS променливите
  var mo = new MutationObserver(refresh);
  var hero = document.getElementById("hero");
  if (hero) mo.observe(hero, { attributes: true, attributeFilter: ["data-state"] });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "dir"] });
  document.addEventListener("visibilitychange", function () { document.hidden ? stop() : start(); });
  addEventListener("pagehide", function () { stop(); mo.disconnect(); });
  start();
})();
