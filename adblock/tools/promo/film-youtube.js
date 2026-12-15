// film-youtube.js — логиката на клипа за YouTube (film-youtube.html). render.mjs вика window.renderAt(t) кадър по кадър;
// тук нищо не чете истинския часовник. Ударите (TL.sfx: slam/hit/glitch) движат и картината: тръс, тъмен удар,
// изместване — нито един не осветява кадъра (светват само мълниите от TL.strikes, ≥ 2 s една от друга).
(function () {
  "use strict";
  const TL = window.PROMO_TIMELINE;
  const S = TL.scenes;
  const $ = (id) => document.getElementById(id);
  const all = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const back = (x) => { x = clamp(x); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const rnd = (a, b) => a + Math.random() * (b - a);

  // ---- the generic player (no logo or interface of a real platform)
  const AD = '<div class="ad"><div class="adart"><b class="big">MEGA SALE</b><b class="pct">−70%</b><span class="cta">Shop now ›</span></div>' +
    '<span class="adchip"><b>Ad</b>1 of 2 · <span class="adleft">0:15</span></span><span class="adskip">Skip in 5</span><div class="adbar"><i></i></div></div>';
  const players = all(".player").map((el) => {
    el.innerHTML = '<div class="clip"><div class="vid"><div class="sun"></div><div class="mtn m1"></div><div class="mtn m2"></div><div class="mtn m3"></div>' +
      '<div class="vbar"><i></i></div><span class="vtime">0:01 / 3:42</span></div>' + (el.dataset.live ? '<span class="live">LIVE</span>' : "") + AD +
      '<div class="ring"></div><div class="veil"></div><div class="counter"><div><small>retry after a stall</small><br /><b>10.0 s</b></div></div></div>' +
      '<div class="shards"></div><canvas class="crk" width="1520" height="856"></canvas>';
    const P = { el, ad: el.querySelector(".ad"), m: all(".mtn", el), vbar: el.querySelector(".vbar i"), vtime: el.querySelector(".vtime"),
      ring: el.querySelector(".ring"), veil: el.querySelector(".veil"), counter: el.querySelector(".counter"), crk: el.querySelector(".crk"), shatter: null };
    if (el.dataset.shatter) P.shatter = makeShatter(P, +el.dataset.shatter, el.id === "p0");
    P.adBars = all(".adbar i", el); P.adSkips = all(".adskip", el); P.adLefts = all(".adleft", el);
    return P;
  });
  const byId = (id) => players.find((p) => p.el.id === id);

  // the shatter: a fan of shards from the impact on the yellow bar; cracks on a canvas (never SVG)
  function makeShatter(P, T, toCamera) {
    const PW = 760, PH = 428, IX = 380, IY = 423;
    const pts = [[0, 0], [PW, 0], [PW, PH], [0, PH]];
    for (let k = 0; k < (toCamera ? 22 : 10); k++) {
      const e = Math.floor(Math.random() * 3), u = Math.random();
      pts.push(e === 0 ? [u * PW, 0] : e === 1 ? [0, u * PH * 0.98] : [PW, u * PH * 0.98]);
    }
    pts.push([IX - 150, PH], [IX + 170, PH]);
    pts.sort((a, b) => Math.atan2(a[1] - IY, a[0] - IX) - Math.atan2(b[1] - IY, b[0] - IX));
    const html = P.ad.outerHTML, box = P.el.querySelector(".shards"), shards = [];
    for (let q = 0; q < pts.length; q++) {
      const p1 = pts[q], p2 = pts[(q + 1) % pts.length];
      const cx = (IX + p1[0] + p2[0]) / 3, cy = (IY + p1[1] + p2[1]) / 3, dx = cx - IX, dy = cy - IY, dl = Math.hypot(dx, dy) || 1;
      const sh = document.createElement("div");
      sh.className = "shard"; sh.innerHTML = html;
      sh.style.clipPath = `polygon(${IX}px ${IY}px,${p1[0].toFixed(1)}px ${p1[1].toFixed(1)}px,${p2[0].toFixed(1)}px ${p2[1].toFixed(1)}px)`;
      sh.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
      sh.style.opacity = 0; box.appendChild(sh);
      const sp = toCamera ? rnd(600, 1300) : rnd(160, 420);
      shards.push({ el: sh, vx: (dx / dl) * sp, vy: (dy / dl) * sp - (toCamera ? rnd(200, 460) : rnd(40, 140)),
        vr: (Math.random() < 0.5 ? -1 : 1) * rnd(120, toCamera ? 460 : 220), grow: toCamera ? rnd(0.9, 2.2) : 0.05 });
    }
    const cracks = [];
    for (let c = 0; c < (toCamera ? 12 : 7); c++) {
      const ang = -Math.PI * (0.04 + (0.92 * (c + Math.random() * 0.6)) / (toCamera ? 12 : 7)), len = rnd(140, 440);
      const pl = [[IX, IY]];
      let x = IX, y = IY;
      for (let s = 0; s < 5; s++) { const a2 = ang + (Math.random() - 0.5) * 0.7; x += (Math.cos(a2) * len) / 5; y += (Math.sin(a2) * len) / 5; pl.push([x, y]); }
      cracks.push(pl);
    }
    return { T, shards, cracks, g: toCamera ? 1400 : 2600 };
  }
  function drawCracks(P, f) {
    const ctx = P.crk.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 760, 428);
    if (f <= 0) return;
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = 3.4; ctx.strokeStyle = "#fff";
    ctx.shadowColor = "rgba(0,229,255,0.95)"; ctx.shadowBlur = 9;
    for (const pl of P.shatter.cracks) {
      let total = 0;
      for (let i = 1; i < pl.length; i++) total += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]);
      let left = total * f;
      ctx.beginPath(); ctx.moveTo(pl[0][0], pl[0][1]);
      for (let i = 1; i < pl.length && left > 0; i++) {
        const L = Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]), k = Math.min(1, left / L);
        ctx.lineTo(pl[i - 1][0] + (pl[i][0] - pl[i - 1][0]) * k, pl[i - 1][1] + (pl[i][1] - pl[i - 1][1]) * k);
        left -= L;
      }
      ctx.stroke();
    }
  }
  // the video under everything keeps playing; the ad's own clock stops at the hit
  function playVideo(P, lt) {
    const d = Math.max(0, lt) * 9;
    P.m.forEach((m, i) => { m.style.transform = `translateX(${(-d * [0.4, 0.7, 1][i]).toFixed(1)}px)`; });
    const vt = Math.max(0, lt);
    P.vbar.style.width = (2 + vt * 1.6).toFixed(2) + "%";
    P.vtime.textContent = "0:" + String(Math.min(59, 1 + Math.floor(vt))).padStart(2, "0") + " / 3:42";
  }
  function adClock(P, la) {
    const bar = (22 + 30 * clamp(la / 0.9)).toFixed(2) + "%", n = Math.max(0, Math.floor(la * 2));
    P.adBars.forEach((b) => { b.style.width = bar; });
    P.adSkips.forEach((s) => { s.textContent = "Skip in " + Math.max(1, 5 - n); });
    P.adLefts.forEach((s) => { s.textContent = "0:1" + Math.max(0, 5 - n); });
  }
  function shatterAt(P, t) {
    const sh = P.shatter, tc = t - (sh.T - 0.02), ts = t - (sh.T + 0.07);
    drawCracks(P, tc < 0 ? 0 : ease(tc / 0.07));
    P.crk.style.opacity = tc < 0 ? 0 : 1 - smooth(ts / 0.2);
    P.ad.style.visibility = ts > 0 ? "hidden" : "visible";
    sh.shards.forEach((s) => {
      if (ts <= 0) { s.el.style.opacity = 0; return; }
      const x = s.vx * ts, y = s.vy * ts + 0.5 * sh.g * ts * ts;
      s.el.style.opacity = (1 - smooth((ts - 0.4) / 0.5)).toFixed(3);
      s.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(s.vr * ts).toFixed(1)}deg) scale(${(1 + s.grow * ts).toFixed(3)})`;
      s.el.style.filter = ts > 0.15 ? `blur(${Math.min(4, (ts - 0.15) * 8).toFixed(2)}px)` : "none";
    });
  }

  // ---- search results: the extension's own badge, slammed in one by one
  const TRK = [3, 27, 9, 41, 1];
  const tone = (n) => (n >= 10 ? ["#82071e", "#ffebe9"] : n >= 4 ? ["#6f4400", "#fff8c5"] : ["#0f5323", "#dafbe1"]);
  const badges = all("#serpWrap .res .t a").map((a, i) => {
    const b = document.createElement("span"), [fg, bg] = tone(TRK[i]);
    b.className = "badge"; b.textContent = "Trackers: " + TRK[i]; b.style.color = fg; b.style.background = bg;
    a.after(b);
    return { el: b, t: 7.65 + 0.25 * i };
  });

  // ---- 21 tiles: an ad in each, broken column by column
  const tilesEl = $("tiles"), tiles = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
    const el = document.createElement("div");
    el.className = "tile";
    const jag = [52, 44, 58, 47, 55].map((x) => x + rnd(-4, 4));
    const left = `polygon(0 0,${jag[0]}% 0,${jag[1]}% 25%,${jag[2]}% 50%,${jag[3]}% 75%,${jag[4]}% 100%,0 100%)`;
    const right = `polygon(${jag[0]}% 0,100% 0,100% 100%,${jag[4]}% 100%,${jag[3]}% 75%,${jag[2]}% 50%,${jag[1]}% 25%)`;
    el.innerHTML = `<span class="ok">✓</span><span class="lab">www.<u></u></span><span class="half" style="clip-path:${left}">AD</span><span class="half" style="clip-path:${right}">AD</span>`;
    tilesEl.appendChild(el);
    tiles.push({ el, t: 12.9 + 0.25 * c, h: all(".half", el), ok: el.querySelector(".ok"), lab: el.querySelector(".lab"), dir: rnd(0.7, 1.3) });
  }

  // ---- measured (1 Dec 2026, tools/compare_blockers.mjs, 2 rounds, default settings): both tests, equal scale from 0,
  // sorted, ranges as ranges — first in each, shared (AdGuard / Ghostery); the test guards „first in both“ from these arrays
  const TURTLE = [["Supreme AdBlock 6.2.1", 130, 130, 1], ["AdGuard", 130, 130], ["Ghostery", 96, 96], ["uBlock Origin Lite", 81, 82], ["Adblock Plus", 29, 29], ["No blocker", 8, 9]];
  const TESTER = [["Supreme AdBlock 6.2.1", 96, 96, 1], ["Ghostery", 96, 96], ["uBlock Origin Lite", 91, 91], ["AdGuard", 75, 75], ["Adblock Plus", 75, 75], ["No blocker", 35, 41]];
  const group = (id, data, max, t0) => data.map((d, i) => {
    const row = document.createElement("div");
    row.className = "bar" + (d[3] ? " us" : "");
    row.innerHTML = '<span class="n"></span><span class="track"><span class="fill"></span><span class="rng"></span></span><span class="v"></span>';
    row.querySelector(".n").textContent = d[0];
    $(id).appendChild(row);
    return { d, max, t: t0 + 0.16 * i, fill: row.querySelector(".fill"), rng: row.querySelector(".rng"), v: row.querySelector(".v") };
  });
  const rows = [...group("barsT", TURTLE, 130, 28.0), ...group("barsA", TESTER, 100, 29.5)];

  // ---- glitch bands (shifted, tinted stripes — not a flash)
  const gl = $("gl"), bands = [];
  for (let i = 0; i < 7; i++) {
    const b = document.createElement("i");
    b.style.top = rnd(60, 980).toFixed(0) + "px"; b.style.height = rnd(10, 46).toFixed(0) + "px";
    b.style.background = i % 2 ? "rgba(255,45,85,0.16)" : "rgba(0,229,255,0.18)";
    gl.appendChild(b); bands.push({ el: b, x: rnd(-80, 80) });
  }

  // ---- text
  function fit(el, max) {
    let fs = parseFloat(getComputedStyle(el).fontSize);
    all(".ln", el).forEach((ln) => { while (ln.offsetWidth > max && fs > 40) { fs -= 2; el.style.fontSize = fs + "px"; } });
  }
  function layout() {
    all(".sl").forEach((h) => { const col = h.closest(".col"); if (h.querySelector(".ln")) fit(h, col ? col.clientWidth : 1640); });
    // a stack holds lines that replace each other: as tall as the tallest, so what follows never overlaps
    all(".stack").forEach((st) => { st.style.height = Math.max(...Array.from(st.children).map((c) => c.offsetHeight + (parseFloat(getComputedStyle(c).marginTop) || 0))) + "px"; });
  }
  const slams = all(".sl"), fxs = all(".fx");
  function slam(el, t) {
    const t0 = +el.dataset.t, t1 = el.dataset.o ? +el.dataset.o : Infinity;
    if (t < t0 || t >= t1 + 0.12) { el.style.opacity = 0; return; }
    const lt = t - t0, k = Math.exp(-lt / 0.12);
    let op = clamp(lt / 0.04), sc = 1.5 - 0.5 * back(lt / 0.22), blur = (1 - ease(lt / 0.14)) * 10;
    if (t >= t1) { const q = clamp((t - t1) / 0.12); op *= 1 - q; sc *= 1 + 0.2 * q; blur += q * 8; }
    el.style.opacity = op.toFixed(3);
    el.style.transform = `scale(${sc.toFixed(4)})`;
    el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
    el.style.textShadow = `${(-9 * k).toFixed(1)}px 0 rgba(255,45,85,${(0.75 * k).toFixed(3)}), ${(9 * k).toFixed(1)}px 0 rgba(0,229,255,${(0.75 * k).toFixed(3)}), ` +
      "0 0 2px rgba(0,0,0,.9), 0 0 16px rgba(0,0,0,.85), 0 8px 34px rgba(0,0,0,.8)";
  }
  function fade(el, t) {
    const t0 = +el.dataset.t, t1 = el.dataset.o ? +el.dataset.o : Infinity;
    let p = ease((t - t0) / 0.3);
    if (t >= t1) p *= 1 - clamp((t - t1) / 0.12);
    el.style.opacity = p.toFixed(3);
    el.style.transform = `translateY(${((1 - ease((t - t0) / 0.3)) * 14).toFixed(1)}px)`;
  }
  function pop(el, t0, t, from) {
    const lt = t - t0, p = back(lt / 0.24);
    el.style.opacity = clamp(lt / 0.05).toFixed(3);
    el.style.transform = `scale(${((from || 1.3) - ((from || 1.3) - 1) * p).toFixed(4)})`;
  }

  // ---- impacts drive the camera
  const impacts = (TL.sfx || []).filter((s) => s.type === "slam" || s.type === "hit" || s.type === "glitch");
  const cam = $("cam"), dim = $("dim");
  function camera(t) {
    let x = 0, y = 0, z = 0, dk = 0, sk = 0, gx = 0, glv = 0;
    impacts.forEach((s, i) => {
      const dt = t - s.t;
      if (dt < 0 || dt > 0.6) return;
      if (s.type === "glitch") {
        if (dt < 0.18) { glv = 1 - dt / 0.18; sk = (Math.floor(dt * 30) % 2 ? -1 : 1) * 3 * glv; gx = (Math.floor(dt * 30) % 2 ? 1 : -1) * 16 * glv; }
        return;
      }
      const a = (s.type === "slam" ? 20 : 7) * (s.g || 1), e = Math.exp(-dt / 0.09);
      x += a * e * Math.sin(dt * 71 + i * 1.7); y += a * e * Math.cos(dt * 59 + i * 2.3);
      z += (s.type === "slam" ? 0.018 : 0.006) * (s.g || 1) * Math.exp(-dt / 0.12);
      dk = Math.max(dk, (s.type === "slam" ? 0.3 : 0.12) * (s.g || 1) * Math.exp(-dt / 0.15));
    });
    cam.style.transform = `translate(${(x + gx).toFixed(2)}px,${y.toFixed(2)}px) scale(${(1 + z).toFixed(4)}) skewX(${sk.toFixed(2)}deg)`;
    dim.style.opacity = dk.toFixed(3);
    bands.forEach((b, i) => {
      b.el.style.opacity = glv > 0 && (Math.floor(t * 30) + i) % 3 !== 0 ? (0.9 * glv).toFixed(3) : 0;
      b.el.style.transform = `translateX(${(b.x * glv).toFixed(1)}px)`;
    });
  }

  // ---- the storm (from the landing page) and the film furniture
  const storm = glStorm(null);
  document.body.insertBefore(storm.el, $("dim"));
  storm.el.style.visibility = "visible";
  window.__amb = 0.12;
  storm.kick();
  const scenes = all(".scene"), fired = {};
  const grain = $("grain").getContext("2d"), gimg = grain.createImageData(960, 540);
  const tc = $("tc"), black = $("black");
  const pad = (n) => String(n).padStart(2, "0");
  const p0 = byId("p0"), p1 = byId("p1"), p2 = byId("p2");

  window.renderAt = function (t) {
    window.__now = t * 1000;
    scenes.forEach((el, i) => {
      const a = S[i], b = S[i + 1];
      let f = (i === 0 ? 1 : smooth((t - a) / 0.06)) * (1 - smooth((t - (b - 0.06)) / 0.06));
      if (i === scenes.length - 1) f = smooth((t - a) / 0.06);
      el.style.opacity = f.toFixed(3);
      el.style.visibility = f > 0 ? "visible" : "hidden";
    });
    slams.forEach((el) => slam(el, t));
    fxs.forEach((el) => fade(el, t));

    // 1 — hook: the player slams in, the ad is shattered toward the camera
    const pw0 = $("pw0"), s0 = 1.45 * (1.12 - 0.12 * back(t / 0.18));
    pw0.style.transform = `scale(${s0.toFixed(4)})`; pw0.style.opacity = clamp(t / 0.04).toFixed(3);
    playVideo(p0, t); adClock(p0, Math.min(t, 0.97)); shatterAt(p0, t);
    p0.veil.style.opacity = (0.62 * smooth((t - 1.0) / 0.25)).toFixed(3);

    // 2 — YouTube: reload → the ad breaks at birth → the retry counter collapses
    const l1 = t - S[1];
    $("pw1").style.transform = `translateX(${((1 - ease(l1 / 0.25)) * 240).toFixed(1)}px) scale(1.05)`;
    playVideo(p1, l1 - 0.4);
    p1.ring.style.opacity = l1 < 0 ? 0 : (1 - smooth((l1 - 0.35) / 0.05)).toFixed(3);
    p1.ring.style.transform = `rotate(${(l1 * 720).toFixed(0)}deg)`;
    const adOn = l1 >= 0.4;
    adClock(p1, Math.min(Math.max(0, l1 - 0.4), 0.42));
    if (!adOn) p1.ad.style.visibility = "hidden";
    else shatterAt(p1, t);
    const lc = t - 4.4;
    p1.veil.style.opacity = (0.72 * smooth(lc / 0.12)).toFixed(3);
    p1.counter.style.opacity = smooth(lc / 0.1).toFixed(3);
    const cv = 10 - 8.5 * ease((lc - 0.05) / 0.4);
    p1.counter.querySelector("b").textContent = lc > 0.5 ? "<1.5 s" : cv.toFixed(1) + " s";

    // 3 — trackers: the page slides in, the badges land one by one
    const l2 = t - S[2], sw = $("serpWrap");
    sw.style.transform = `translateY(-50%) translateX(${((1 - ease(l2 / 0.25)) * 260).toFixed(1)}px)`;
    sw.style.opacity = clamp(l2 / 0.06).toFixed(3);
    badges.forEach((b) => { if (t < b.t) b.el.style.opacity = 0; else pop(b.el, b.t, t, 1.9); });

    // 4 — 21 hosts: each column of ads breaks, a fixed www. host is left
    tiles.forEach((k) => {
      const dt = t - k.t;
      if (dt < 0) {
        k.h.forEach((h) => { h.style.opacity = 1; h.style.transform = "none"; });
        k.ok.style.opacity = 0; k.lab.style.opacity = 0; k.el.style.borderColor = ""; k.el.style.boxShadow = "";
        return;
      }
      k.h.forEach((h, j) => {
        const sgn = j ? 1 : -1;
        h.style.transform = `translate(${(sgn * 140 * k.dir * dt).toFixed(1)}px,${(-60 * dt + 0.5 * 2400 * dt * dt).toFixed(1)}px) rotate(${(sgn * 160 * dt).toFixed(1)}deg)`;
        h.style.opacity = (1 - smooth((dt - 0.15) / 0.25)).toFixed(3);
      });
      pop(k.ok, k.t + 0.03, t, 1.6); k.lab.style.opacity = ease((dt - 0.05) / 0.2).toFixed(3);
      const g = Math.exp(-dt / 0.35);
      k.el.style.borderColor = "rgba(0,229,255," + (0.35 + 0.5 * g).toFixed(3) + ")";
      k.el.style.boxShadow = "0 0 " + (10 + 30 * g).toFixed(0) + "px rgba(0,229,255," + (0.15 + 0.45 * g).toFixed(3) + ")";
    });

    // 5 — levels → lighter pages → who we stopped
    all(".plate").forEach((pl) => {
      const t0 = +pl.dataset.t, lt = t - t0, out = clamp((t - 19.0) / 0.12);
      if (lt < 0) { pl.style.opacity = 0; return; }
      pl.style.opacity = (clamp(lt / 0.05) * (1 - out)).toFixed(3);
      pl.style.transform = `translateY(${(-260 * (1 - back(lt / 0.24))).toFixed(1)}px) scale(${(1 + 0.15 * out).toFixed(3)})`;
    });
    const mem = $("mem"), lm = t - 19.15, mo = clamp((t - 21.3) / 0.12);
    mem.style.opacity = (clamp(lm / 0.08) * (1 - mo)).toFixed(3);
    all(".mrow", mem).forEach((r, i) => {
      const val = i ? 64 : 123, p = ease((lm - 0.15 - i * 0.25) / 0.8), w = (val / 130) * 100 * p;
      r.querySelector(".fill").style.width = w.toFixed(2) + "%";
      const v = r.querySelector(".v");
      v.style.opacity = ease((lm - 0.5 - i * 0.25) / 0.3).toFixed(3);
      if (val > 90) { v.classList.add("in"); v.style.left = "auto"; v.style.right = `calc(${(100 - w).toFixed(2)}% + 16px)`; }
      else { v.style.right = "auto"; v.style.left = `calc(${w.toFixed(2)}% + 16px)`; }
    });
    const who = $("who"), lw = t - 21.4;
    if (lw < 0) who.style.opacity = 0;
    else { who.style.opacity = clamp(lw / 0.06).toFixed(3); who.style.transform = `translateY(-50%) scale(${(1.08 - 0.08 * back(lw / 0.24)).toFixed(4)})`; }
    all(".wrow", who).forEach((r, i) => {
      const p = ease((lw - 0.15 - i * 0.09) / 0.25);
      r.style.opacity = p.toFixed(3); r.style.transform = `translateX(${((1 - p) * 40).toFixed(1)}px)`;
    });

    // 6 — stitched-in: the playhead reaches the ad inside the stream and jumps over it
    const l5 = t - S[5];
    playVideo(p2, l5 + 40);
    let pos = 20 + 20 * smooth((t - 23.15) / 1.0);
    if (t >= 24.15) pos = 40 + 1.2 * clamp((t - 24.15) / 0.25);
    if (t >= 24.4) pos = 58 + 1.6 * (t - 24.4);
    // what was watched: up to the ad, then from its end on — the ad itself stays unplayed
    $("played").style.width = Math.min(pos, 40).toFixed(2) + "%"; $("head").style.left = pos.toFixed(2) + "%";
    const p2b = $("played2"); p2b.style.left = "58%"; p2b.style.borderRadius = "0"; p2b.style.width = Math.max(0, pos - 58).toFixed(2) + "%";
    $("adseg").style.opacity = t >= 24.4 ? "0.5" : "1";
    p2.ad.style.visibility = t >= 24.05 && t < 24.4 ? "visible" : "hidden";
    adClock(p2, Math.max(0, t - 24.05));
    const st = $("streak"), ls = t - 24.4;
    st.style.width = ls >= 0 ? "18%" : "0"; st.style.opacity = ls >= 0 ? (1 - smooth(ls / 0.35)).toFixed(3) : 0;

    // 7 — measured
    rows.forEach((r) => {
      const [, lo, hi] = r.d, p = ease((t - r.t) / 0.9), q = ease((t - r.t - 0.9) / 0.3);
      r.fill.style.width = ((lo / r.max) * 100 * p).toFixed(2) + "%";
      r.rng.style.left = ((lo / r.max) * 100).toFixed(2) + "%";
      r.rng.style.width = (((hi - lo) / r.max) * 100 * q).toFixed(2) + "%";
      r.v.textContent = p <= 0 ? "" : hi > lo && q >= 1 ? lo + "–" + hi : String(Math.round(lo * p));
    });
    all(".bh").forEach((h, i) => { h.style.opacity = ease((t - (27.8 + 1.5 * i)) / 0.3).toFixed(3); });
    $("source").style.opacity = ease((t - 27.6) / 0.4).toFixed(3);

    // 9 — end card
    const le = t - S[8];
    if (le >= 0) pop($("endShield"), S[8], t, 1.35); else $("endShield").style.opacity = 0;
    if (t >= S[8] + 0.2) pop($("endName"), S[8] + 0.2, t, 1.2); else $("endName").style.opacity = 0;
    [["endLine", 0.6], ["endUrl", 0.9], ["endCredit", 1.4]].forEach(([id, d]) => {
      const p = ease((le - d) / 0.4), n = $(id);
      n.style.opacity = p.toFixed(3); n.style.transform = `translateY(${((1 - p) * 16).toFixed(1)}px)`;
    });

    camera(t);
    TL.strikes.forEach((s, i) => { if (!fired[i] && t >= s.t) { fired[i] = true; storm.strike(s.p, s.x, s.y); } });
    const q = window.__q; window.__q = []; q.forEach((cb) => cb(window.__now));
    black.style.opacity = Math.max(1 - smooth(t / 0.05), smooth((t - (TL.duration - 1.4)) / 1.3)).toFixed(3);
    const d = gimg.data;
    for (let k = 0; k < d.length; k += 4) { const v = Math.random() * 255; d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255; }
    grain.putImageData(gimg, 0, 0);
    const fr = Math.floor(t * TL.fps + 1e-6), sec = Math.floor(fr / TL.fps);
    tc.textContent = "00:" + pad(Math.floor(sec / 60)) + ":" + pad(sec % 60) + ":" + pad(fr % TL.fps);
    return true;
  };

  // the cover (YouTube thumbnail): the frame of the hit with its own line
  window.coverText = function (txt) {
    const h = $("hook");
    if (txt) { h.dataset.keep = h.innerHTML; h.innerHTML = txt; h.style.fontSize = ""; fit(h, 1640); h.style.opacity = 1; h.style.transform = "none"; h.style.filter = "none"; }
    else if (h.dataset.keep) { h.innerHTML = h.dataset.keep; h.style.fontSize = ""; fit(h, 1640); }
  };

  // measure the text only with the real fonts (render.mjs waits for __ready)
  Promise.all(["900 124px Archivo", "800 66px Archivo", "400 19px 'Martian Mono'", "500 24px 'Alegreya Sans SC'"].map((f) => document.fonts.load(f)))
    .then(() => { layout(); window.__ready = true; });
})();
