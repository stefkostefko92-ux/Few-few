/* Началните: една нишка светлина минава през цялата страница — излиза от карбона, става въже на
   асансьора, слиза по етажите и влиза между вратите. Позициите идват от скрола; рисува се само при
   промяна (без постоянен цикъл). prefers-reduced-motion: нишката стои цяла, стъпките са без преход. */
(function () {
  var $ = function (i) { return document.getElementById(i); }, Q = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var rm = matchMedia("(prefers-reduced-motion:reduce)").matches, phone = matchMedia("(max-width:520px)");
  var S = function (t) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  var small = function () { return innerWidth <= 900; }, topOf = function (e) { return e.getBoundingClientRect().top + scrollY; };

  // ── кабината: всеки етаж добавя пласт ──
  var cab = $("cab"), sl = Q(".sl", cab), f = [4, 3, 2, 1, 0].map(function (k) { return $("p" + k); }), dim = Q(".dim"),
    cop = document.querySelector(".cop"), b = Q("a", cop), wh = $("wh"), st = $("st"), last = -2;
  function floors() {
    var m = innerHeight * .54, i = -1, top = f[0].getBoundingClientRect().top, en = st.getBoundingClientRect(), q = 1e9;
    var ride = top <= innerHeight * .62 && en.top >= innerHeight * .75;
    cop.classList.toggle("off", !ride);
    document.body.classList.toggle("busy", ride || (en.top < innerHeight * .5 && en.bottom > innerHeight * .5));
    if (top < innerHeight * .62) f.forEach(function (e, j) { var r = e.getBoundingClientRect(), t = Math.abs((r.top + r.bottom) / 2 - m); if (t < q) { q = t; i = j; } });
    if (i === last) return;
    last = i;
    cab.style.setProperty("--z", i < 0 ? 4.45 : 4 - i);
    var on = function (l) { l.forEach(function (e, j) { e.classList.toggle("on", j === i); }); };
    sl.forEach(function (e, j) { e.classList.toggle("in", j <= i); });
    on(dim); on(b); on(f);
    b.forEach(function (e, j) { if (j === i) e.setAttribute("aria-current", "true"); else e.removeAttribute("aria-current"); });
    f.forEach(function (e, j) { e.querySelector("figure i").classList.toggle("in", j === i); });
    run();
  }
  b.forEach(function (e, j) { e.addEventListener("click", function (v) { v.preventDefault(); f[j].scrollIntoView({ block: "center", behavior: rm ? "auto" : "smooth" }); }); });

  // ── вратите и петте пласта: 0 затворено · 1 разглобено · 2–5 проектите · 6 сглобено ──
  var im = Q(".dev img"), tx = Q(".tx"), lb = Q(".lb"), card = Q(".card"), sh = document.querySelector(".sh"), dr = Q(".dr"),
    T = [1.9, 1.35, 1.15, .95, .55], C = .866, N = 6, zc = [], z = 0, F = { 2: 4, 3: 3, 4: 2, 5: 1 };
  T.forEach(function (t) { zc.push(z + t / 2); z += t; });
  var mid = z / 2;
  tx.forEach(function (e) { e.ks = e.getAttribute("data-k").split(" ").map(Number); });
  function state(k) {
    return zc.map(function (c, i) {
      if (k <= 1) return [c - mid + (i - 2) * (small() ? 1.75 : 2.25), 1];
      if (k === 6) return [c - mid, 1];
      return [(i - F[k]) * 11 + (small() ? -3.4 : -4.3), i === F[k] ? 1 : 0];
    });
  }
  function dev() {
    var r = st.getBoundingClientRect();
    if (r.top > innerHeight * 1.2 || r.bottom < -50) return;
    var p0 = Math.min(N, Math.max(0, -r.top / (r.height - innerHeight) * (N + .5))), fl = Math.min(N - 1, Math.floor(p0)), fr = p0 - fl,
      p = rm ? Math.round(p0) : fl + S(fl === 0 ? fr / .8 : (fr - .26) / .5), a = Math.min(N - 1, Math.floor(p)), t = p - a, A = state(a), B = state(a + 1),
      u = im[0].offsetWidth / 17.2, open = S(p * 1.05), y0 = 0;
    dr[0].style.transform = "translateX(" + -open * 102 + "%)"; dr[1].style.transform = "translateX(" + open * 102 + "%)";
    im.forEach(function (e, i) {
      var y = -(A[i][0] + (B[i][0] - A[i][0]) * t) * C * u, o0 = A[i][1], o1 = B[i][1], o = o0 > o1 ? 1 - S(t * 2) : o1 > o0 ? S((t - .25) / .6) : o0;
      e.style.setProperty("--y", y + "px"); e.style.setProperty("--o", o.toFixed(3));
      lb[i].style.setProperty("--y", y + "px"); lb[i].style.setProperty("--l", (S((p - .6) * 3) * (1 - S((p - 1.05) * 5))).toFixed(3));
      if (!i) y0 = y;
    });
    sh.style.setProperty("--y", y0 + u * 2.2 + "px"); sh.style.setProperty("--o", (a >= 5 ? S((t - .3) / .6) : 1 - S((p - 1) * 2)).toFixed(3));
    var k = Math.round(p);
    tx.forEach(function (e) { e.classList.toggle("on", e.ks.indexOf(k) >= 0); });
    card.forEach(function (e) { e.classList.toggle("on", +e.getAttribute("data-k") === k && Math.abs(p - k) < .3); });
  }
  // с клавиатура или екранен четец: фокусът в стъпка докарва страницата до нея
  tx.forEach(function (e) {
    e.addEventListener("focusin", function () {
      if (!e.classList.contains("on")) scrollTo({ top: topOf(st) + (st.offsetHeight - innerHeight) * Math.min(1, (e.ks[0] + (e.ks[0] < 6 ? .1 : .4)) / (N + .5)), behavior: "auto" });
    });
  });

  // ── нишката ──
  var c = $("t"), x = c.getContext("2d"), P = [], W = 0, H = 0, m = 0, px = 0, py = 0, pr = 0;
  // точка (u,v) от картинката → място в страницата, със сметнат object-fit
  function spot(e, u, v, iw, ih) {
    var r = e.getBoundingClientRect(), s = getComputedStyle(e), k = s.objectFit === "cover" ? Math.max(r.width / iw, r.height / ih) : r.width / iw,
      o = s.objectPosition.split(" ").map(function (a) { return parseFloat(a) / 100; });
    return [r.left + (r.width - iw * k) * o[0] + u * iw * k, r.top + scrollY + (r.height - ih * k) * o[1] + v * ih * k];
  }
  function seg(p0, p1, p2, p3, w0, w1) {
    for (var i = 0; i <= 60; i++) {
      var t = i / 60, u = 1 - t, k = Math.min(1, t / .35), j = Math.max(0, (t - .7) / .3), q = function (n) { return u * u * u * p0[n] + 3 * u * u * t * p1[n] + 3 * u * t * t * p2[n] + t * t * t * p3[n]; };
      P.push([q(0), q(1), w0 + (5 - w0) * k * (2 - k) + (w1 - 5) * j * j]);
    }
  }
  function build() {
    W = document.documentElement.clientWidth; H = innerHeight;
    var D = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); }
    x.setTransform(D, 0, 0, D, 0, 0); P = [];
    var q = W - 9, a = phone.matches ? spot($("i1"), .5807, .995, 1000, 1116) : spot($("i1"), .598, .995, 2880, 1800),
      lt = topOf($("i2")), so = topOf($("solutions")), dt = topOf(st), i3 = $("i3").getBoundingClientRect(), ct = topOf($("contact"));
    if (small()) {
      var l = topOf($("l1")), bt = $("l1").querySelector(".cta").getBoundingClientRect().bottom + scrollY;
      seg(a, [a[0] + 4, a[1] + 46], [q, l - 6], [q, l + 44], W * .016, 5); P.push([q, bt - 30, 5]);
      seg([q, bt - 30], [q, bt + 40], [W * .3, lt - 60], [-10, lt - 6], 5, 5); P.push(null);
      seg([W + 8, so - 40], [W + 8, so + 10], [q, so + 10], [q, so + 90], 5, 5);
      var g = f[4].getBoundingClientRect().bottom + scrollY; P.push([q, g - 60, 5]);
      seg([q, g - 60], [q, g + 20], [W / 2, g - 10], [W / 2, dt + 2], 5, 4);
    } else {
      seg(a, [a[0] + W * .05, a[1] + (lt - a[1]) * .62], [W * .2, lt - W * .05], [-14, lt - 4], W * .016, W * .006); P.push(null);
      var tw = $("tw").getBoundingClientRect(); m = tw.width / 9.104; px = tw.left + 2.264 * m; py = tw.top + scrollY + 2.562 * m; pr = .468 * m;
      var an = -1.95, ex = px + Math.cos(an) * pr * .93, ey = py + Math.sin(an) * pr;
      seg([W + 8, so - 10], [W * .86, so + m * .25], [ex + 2.3 * m, ey - .92 * m], [ex, ey], 5, 4);
      for (var i = 0; i <= 26; i++) { var n = an - (Math.PI + an) * i / 26; P.push([px + Math.cos(n) * pr * .93, py + Math.sin(n) * pr, 4]); }
      P.push("cab"); P.push(null);
      P.push([tw.left + 1.855 * m, tw.top + scrollY + 21.75 * .9877 * m, 4]); P.push([W / 2, dt + 2, 4]);
    }
    P.push(null);
    if (small()) {
      // телефон: по десния ръб, покрай текста, и влиза във формата
      var fm = topOf($("form"));
      seg([W * .5, ct - 2], [W * .5, ct + 60], [q, ct + 40], [q, ct + 120], 5, 5); P.push([q, fm - 50, 5]);
      seg([q, fm - 50], [q, fm - 14], [W * .8, fm - 34], [W * .8, fm + 1], 5, 5);
    } else {
      var ix = Math.max(-.05 * W, i3.left + .186 * i3.width), iy = i3.top + scrollY + i3.width * .036;
      seg([W * .5, ct - 2], [W * .5, ct + (iy - ct) * .62], [ix - W * .05, ct + (iy - ct) * .35], [ix, iy], 5, W * .018);
    }
    draw();
  }
  var INK = [[4.6, "#00e5ff0c"], [2.5, "#00e5ff20"], [1, "#00e5ff"], [.3, "#b8f8ff"]];
  function draw() {
    var y = scrollY, lim = rm ? 1e9 : y + H * .88, cb = cab.getBoundingClientRect(), k = small() ? .75 : 1,
      L = P.map(function (p) { return p === "cab" ? [px - pr * .93, cb.top + y + cb.height * .115, 4] : p; });
    x.clearRect(0, 0, W, H);
    INK.forEach(function (s) {
      var a = null; x.strokeStyle = s[1]; x.lineCap = s[0] > 1 ? "butt" : "round";
      L.forEach(function (p) {
        if (p && a) {
          var lo = Math.min(p[1], a[1]), hi = Math.max(p[1], a[1]);
          if (lo < lim && hi > y - 60 && lo < y + H + 60) {
            var e = p[1] > lim && a[1] < lim ? [a[0] + (p[0] - a[0]) * (lim - a[1]) / (p[1] - a[1]), lim] : p[1] <= lim && a[1] <= lim ? p : null;
            if (e) { x.lineWidth = p[2] * s[0] * k; x.beginPath(); x.moveTo(a[0], a[1] - y); x.lineTo(e[0], e[1] - y); x.stroke(); }
          }
        }
        a = p;
      });
    });
    if (!small() && m) wh.style.transform = "matrix(.891,.071,0,.988,0,0) rotate(" + (rm ? 0 : -(cb.top + y - py) / pr) + "rad) matrix(1.1223,-.0807,0,1.0121,0,0)";
  }
  var raf = 0, until = 0;
  function tick() { raf = 0; floors(); dev(); draw(); if (performance.now() < until) kick(); }
  function kick() { if (!raf) raf = requestAnimationFrame(tick); }
  function run() { until = performance.now() + (rm ? 60 : 1300); kick(); }

  // ── студиото: лентата с проекти и появяването на секциите ──
  var ws = document.querySelector(".ws"), ar = Q(".ar button");
  function ends() { ar[0].disabled = ws.scrollLeft < 8; ar[1].disabled = ws.scrollLeft > ws.scrollWidth - ws.clientWidth - 8; }
  ar.forEach(function (e, i) { e.addEventListener("click", function () { ws.scrollBy({ left: (i ? 1 : -1) * ws.clientWidth * .8, behavior: rm ? "auto" : "smooth" }); }); });
  ws.addEventListener("scroll", ends, { passive: true });
  if ("IntersectionObserver" in window) {
    // картинките на вратите се теглят, когато човек наближи партера
    var near = new IntersectionObserver(function (l) { if (l[0].isIntersecting) { near.disconnect(); dr.forEach(function (e) { e.style.backgroundImage = "url(" + st.getAttribute("data-doors") + ")"; }); } }, { rootMargin: "1600px 0px" });
    near.observe(st);
    if (!rm) {
      var io = new IntersectionObserver(function (l) { l.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("vis"); io.unobserve(e.target); } }); }, { rootMargin: "0px 0px -8% 0px" });
      Q(".sec>h2,.pd-g>*,.lab>*,.se-g>*,.t,.ad,.ab-g>*,.cv,.gm,.fq>div,.ws li").forEach(function (e) { if (e.getBoundingClientRect().top > innerHeight) { e.classList.add("hv"); io.observe(e); } });
    }
  } else dr.forEach(function (e) { e.style.backgroundImage = "url(" + st.getAttribute("data-doors") + ")"; });

  // вход към админ панела, както досега
  addEventListener("keydown", function (e) { if (e.ctrlKey && e.shiftKey && /^a$/i.test(e.key)) { e.preventDefault(); location.assign("/admin/"); } });

  addEventListener("scroll", kick, { passive: true });
  addEventListener("resize", function () { build(); ends(); kick(); });
  addEventListener("load", build);
  if ("ResizeObserver" in window) new ResizeObserver(build).observe(document.body);
  build(); ends(); kick();
})();
