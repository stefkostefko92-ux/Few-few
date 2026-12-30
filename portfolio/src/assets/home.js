/* home.js — началната: кабината на асансьора, вратите и стаята, и нишката светлина, която ги свързва.
   Всичко идва от скрола и се рисува само при промяна (без постоянен цикъл). prefers-reduced-motion: нишката стои
   цяла, стъпките са без преход. Без JS страницата е наредена едно под друго (home.css). */
(function () {
  var $ = function (i) { return document.getElementById(i); }, Q = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  var rm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  var S = function (t) { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  var small = function () { return innerWidth <= 900; }, topOf = function (e) { return e.getBoundingClientRect().top + scrollY; };

  // ── асансьорът: кабината стига до етажа в средата на екрана и го пали; бутонът вика етаж и гаси останалите ──
  var bd = $("bd"), tw = bd.querySelector(".tw"), cab = $("cab"), fl = Q(".fl", bd), bt = Q(".lift button", bd), last = -1;
  function place() {
    var r = fl[0].querySelector(".rv").getBoundingClientRect().height;
    cab.style.setProperty("--ch", (r * .69).toFixed(1) + "px");
    if (last >= 0) ride(last);
  }
  function ride(i) { var v = fl[i].querySelector(".rv"); cab.style.setProperty("--y", (v.getBoundingClientRect().bottom - tw.getBoundingClientRect().top - tw.clientTop - v.offsetHeight * .073).toFixed(1) + "px"); }
  function floors() {
    var m = innerHeight * .54, i = 0, q = 1e9;
    fl.forEach(function (e, j) { var r = e.getBoundingClientRect(), t = Math.abs((r.top + r.bottom) / 2 - m); if (t < q) { q = t; i = j; } });
    if (i === last) return;
    last = i; ride(i);
    fl.forEach(function (e, j) { e.classList.toggle("on", j === i); });
    bt.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-filter") === fl[i].getAttribute("data-branch")); });
    run();
  }
  bt.forEach(function (b) {
    b.addEventListener("click", function () {
      var k = b.getAttribute("data-filter");
      bt.forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      fl.forEach(function (e) {
        var hit = e.getAttribute("data-branch") === k;
        e.classList.toggle("off", k !== "all" && !hit);
        if (hit) e.scrollIntoView({ block: "center", behavior: rm ? "auto" : "smooth" });
      });
    });
  });

  // ── вратите (0 → .8) и стаята: план · форма · материали · отворено; нишката я преначертава отляво надясно ──
  var st = $("process"), dr = Q(".dr", st), fr = st.querySelector(".fr .rv"), li = Q(".tx li", st), N = 4.7, W4 = [[1.3, 1.95], [2.3, 2.95], [3.3, 3.95]];
  function stage() {
    var r = st.getBoundingClientRect();
    if (r.top > innerHeight * 1.2 || r.bottom < -50) return;
    var p = Math.min(N, Math.max(0, -r.top / (r.height - innerHeight) * N)), open = S(p / .8), lx = 0, lo = 0;
    dr[0].style.transform = "translateX(" + -open * 102 + "%)"; dr[1].style.transform = "translateX(" + open * 102 + "%)";
    W4.forEach(function (a, i) {
      var w = rm ? (p > (a[0] + a[1]) / 2 ? 1 : 0) : S((p - a[0]) / (a[1] - a[0]));
      fr.style.setProperty("--w" + (i + 2), (w * 100).toFixed(2) + "%");
      if (w > 0 && w < 1) { lx = w; lo = Math.min(1, w * 12, (1 - w) * 12); }
    });
    fr.style.setProperty("--lx", (lx * fr.offsetWidth).toFixed(1) + "px"); fr.style.setProperty("--lo", lo.toFixed(2));
    var k = 1 + (p > 1.62) + (p > 2.62) + (p > 3.62);
    li.forEach(function (e, i) { e.classList.toggle("on", i + 1 === k); });
  }

  // ── нишката ──
  var c = $("t"), x = c.getContext("2d"), P = [], W = 0, H = 0;
  function seg(p0, p1, p2, p3, w0, w1) {
    for (var i = 0; i <= 60; i++) {
      var t = i / 60, u = 1 - t, q = function (n) { return u * u * u * p0[n] + 3 * u * u * t * p1[n] + 3 * u * t * t * p2[n] + t * t * t * p3[n]; };
      P.push([q(0), q(1), w0 + (w1 - w0) * t]);
    }
  }
  function build() {
    W = document.documentElement.clientWidth; H = innerHeight;
    var D = Math.min(devicePixelRatio || 1, 2);
    if (c.width !== Math.round(W * D) || c.height !== Math.round(H * D)) { c.width = Math.round(W * D); c.height = Math.round(H * D); }
    x.setTransform(D, 0, 0, D, 0, 0); P = [];
    var h = topOf($("top")) + $("top").offsetHeight, dt = topOf(st), ct = topOf($("contact")), t = tw.getBoundingClientRect(), a = t.top + scrollY, z = a + t.height;
    if (small()) {
      // телефон: влиза отляво, слиза по десния ръб покрай стаите и се прибира в процепа на вратите
      var q = W - 9;
      seg([-8, h + 8], [W * .3, h + 40], [q, h - 10], [q, h + 110], 4, 4); P.push([q, z - 40, 4]);
      seg([q, z - 40], [q, z + 90], [W / 2, dt - 130], [W / 2, dt + 2], 4, 4); P.push(null);
      var fm = topOf($("cform"));
      seg([W * .5, ct - 2], [W * .5, ct + 60], [q, ct + 40], [q, ct + 120], 4, 4); P.push([q, fm - 40, 4]);
      seg([q, fm - 40], [q, fm - 8], [W * .8, fm - 24], [W * .8, fm + 1], 4, 4);
    } else {
      var s = cab.getBoundingClientRect(), sx = s.left + s.width / 2;
      seg([-14, h + 4], [W * .12, h + 40], [sx, a - (a - h) * .72], [sx, a], 9, 4);
      P.push("cab"); P.push(null);
      seg([sx, z], [sx, z + (dt - z) * .7], [W / 2, dt - (dt - z) * .7], [W / 2, dt + 2], 4, 4); P.push(null);
      var i3 = document.querySelector(".end>img").getBoundingClientRect(), ix = Math.max(-.05 * W, i3.left + .186 * i3.width), iy = i3.top + scrollY + i3.width * .036;
      seg([W * .5, ct - 2], [W * .5, ct + (iy - ct) * .62], [ix - W * .05, ct + (iy - ct) * .35], [ix, iy], 4, W * .018);
    }
    P.cx = small() ? 0 : cab.getBoundingClientRect().left + cab.offsetWidth / 2;
    draw();
  }
  var INK = [[4.6, "#00e5ff0c"], [2.5, "#00e5ff20"], [1, "#00e5ff"], [.3, "#b8f8ff"]];
  function draw() {
    var y = scrollY, lim = rm ? 1e9 : y + H * .88, cb = cab.getBoundingClientRect().top + y - parseFloat(cab.style.getPropertyValue("--ch") || 0) + 2,
      L = P.map(function (p) { return p === "cab" ? [P.cx, cb, 4] : p; });
    x.clearRect(0, 0, W, H);
    INK.forEach(function (s) {
      var a = null; x.strokeStyle = s[1]; x.lineCap = s[0] > 1 ? "butt" : "round";
      L.forEach(function (p) {
        if (p && a) {
          var lo = Math.min(p[1], a[1]), hi = Math.max(p[1], a[1]);
          if (lo < lim && hi > y - 60 && lo < y + H + 60) {
            var e = p[1] > lim && a[1] < lim ? [a[0] + (p[0] - a[0]) * (lim - a[1]) / (p[1] - a[1]), lim] : p[1] <= lim && a[1] <= lim ? p : null;
            if (e) { x.lineWidth = p[2] * s[0]; x.beginPath(); x.moveTo(a[0], a[1] - y); x.lineTo(e[0], e[1] - y); x.stroke(); }
          }
        }
        a = p;
      });
    });
  }
  var raf = 0, until = 0;
  function tick() { raf = 0; floors(); stage(); draw(); if (performance.now() < until) kick(); }
  function kick() { if (!raf) raf = requestAnimationFrame(tick); }
  function run() { until = performance.now() + (rm ? 60 : 1300); kick(); }

  // ── стаята на живо: при задържане върху нея сайтът тръгва на екрана ѝ (най-много два наведнъж) ──
  if (matchMedia("(hover:hover) and (pointer:fine) and (min-width:901px)").matches && !(navigator.connection && navigator.connection.saveData)) {
    var live = [];
    Q("[data-preview]").forEach(function (a) {
      var box = a.querySelector(".scr"), t = 0, f = null;
      a.addEventListener("pointerenter", function () {
        clearTimeout(t);
        t = setTimeout(function () {
          if (f) return;
          f = document.createElement("iframe"); f.src = a.getAttribute("data-preview"); f.title = ""; f.tabIndex = -1; f.setAttribute("aria-hidden", "true");
          f.style.transform = "scale(" + box.clientWidth / 1440 + ")";
          var me = f; me.addEventListener("load", function () { setTimeout(function () { me.classList.add("on"); }, 250); });
          box.appendChild(f); live.push(function () { me.remove(); if (f === me) f = null; });
          if (live.length > 2) live.shift()();
        }, 280);
      });
      a.addEventListener("pointerleave", function () { clearTimeout(t); });
    });
  }

  // ── студиото: лентата с проекти и появяването на секциите ──
  var ws = document.querySelector(".ws"), ar = Q(".ar button");
  function ends() { ar[0].disabled = ws.scrollLeft < 8; ar[1].disabled = ws.scrollLeft > ws.scrollWidth - ws.clientWidth - 8; }
  ar.forEach(function (e, i) { e.addEventListener("click", function () { ws.scrollBy({ left: (i ? 1 : -1) * ws.clientWidth * .8, behavior: rm ? "auto" : "smooth" }); }); });
  ws.addEventListener("scroll", ends, { passive: true });
  var doors = function () { dr.forEach(function (e) { e.style.backgroundImage = "url(" + st.getAttribute("data-doors").replace("{w}", innerWidth * Math.min(2, devicePixelRatio || 1) > 1700 ? 2880 : 1600) + ")"; }); };
  if ("IntersectionObserver" in window) {
    var near = new IntersectionObserver(function (l) { if (l[0].isIntersecting) { near.disconnect(); doors(); } }, { rootMargin: "1600px 0px" });
    near.observe(st);
    if (!rm) {
      var io = new IntersectionObserver(function (l) { l.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("vis"); io.unobserve(e.target); } }); }, { rootMargin: "0px 0px -8% 0px" });
      Q(".in0>*,.hd>div:first-child,.ws li,.sec>h2,.wy>div,.t,.fq>div").forEach(function (e) { if (e.getBoundingClientRect().top > innerHeight) { e.classList.add("hv"); io.observe(e); } });
    }
  } else doors();

  addEventListener("scroll", kick, { passive: true });
  var all = function () { place(); build(); ends(); kick(); };
  addEventListener("resize", all); addEventListener("load", all);
  if ("ResizeObserver" in window) new ResizeObserver(all).observe(document.body);
  all();
})();
