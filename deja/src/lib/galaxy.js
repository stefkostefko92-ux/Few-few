// Галактиката на паметта — визуализацията. Всяка звезда е истинска страница; близките по
// смисъл са близо (PCA на векторите), съзвездията са теми (k-means) с имена от заглавията.
// Canvas 2D с перспектива, без SVG и без библиотеки. Движение само ако е позволено
// (prefers-reduced-motion и „Жив фон“) — иначе статична карта, която пак се върти с мишка/клавиши.

const TAU = Math.PI * 2;
const FRAME_MS = 1000 / 30;
const IDLE_MS = 25000; // без вход → авто-въртенето спира (CPU)
const INTRO_MS = 1700;
const FLY_MS = 1400;
const PICK_PX = 16;
const NEIGHBORS = 2;

// тюркоаз · виолетово · розово · кехлибар · синьо · лайм · корал · лавандула · мента
const HUES = {
  dark: [
    '94,234,212',
    '167,150,255',
    '244,140,200',
    '251,191,94',
    '125,175,255',
    '190,240,120',
    '255,140,120',
    '210,180,255',
    '120,230,170',
  ],
  light: [
    '13,148,136',
    '91,72,214',
    '190,40,130',
    '190,110,10',
    '30,90,200',
    '70,140,20',
    '200,70,50',
    '120,80,200',
    '20,130,80',
  ],
};

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const darkMq = matchMedia('(prefers-color-scheme: dark)');

function sprite(rgb, ring) {
  const s = 48;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  if (ring) {
    g.strokeStyle = `rgba(${rgb},0.95)`;
    g.lineWidth = 5;
    g.beginPath();
    g.arc(s / 2, s / 2, s / 2 - 8, 0, TAU);
    g.stroke();
  }
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, `rgba(255,255,255,${ring ? 0 : 1})`);
  grad.addColorStop(0.18, `rgba(${rgb},${ring ? 0.5 : 0.95})`);
  grad.addColorStop(0.45, `rgba(${rgb},0.28)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

export function mountGalaxy(host, { el, t, onOpen, animate = true }) {
  host.classList.add('galaxy', 'lg');
  const head = el('div', 'galaxy-head');
  const title = el('h2', 'galaxy-title', t('galaxyTitle'));
  const count = el('span', 'galaxy-count');
  head.append(title, count);
  const stage = el('div', 'galaxy-stage');
  const canvas = el('canvas', 'galaxy-canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  const tip = el('div', 'galaxy-tip');
  tip.hidden = true;
  const tipTitle = el('strong', 'galaxy-tip-title');
  const tipSub = el('span', 'galaxy-tip-sub');
  tip.append(tipTitle, tipSub);
  const empty = el('p', 'galaxy-empty', t('galaxyEmpty'));
  empty.hidden = true;
  stage.append(canvas, tip, empty);
  const hint = el('p', 'galaxy-hint', t('galaxyHint'));
  host.replaceChildren(head, stage, hint);

  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let dpr = 1;
  let points = [];
  let clusters = [];
  let links = [];
  let sprites = [];
  let theme = darkMq.matches ? 'dark' : 'light';
  // камера
  let yaw = 0.6;
  let pitch = -0.25;
  let dist = 2.7;
  let fly = null; // { t0, from: [yaw,pitch,dist], to: [...] }
  let introT0 = 0;
  let highlight = null; // Set от urlKey или null
  let hover = -1;
  let drag = null;
  let animateWanted = animate;
  let raf = 0;
  let last = 0;
  let lastInput = performance.now();
  let projected = new Float32Array(0); // sx, sy, scale, depth за всяка точка

  const moving = () => animateWanted && !reduce.matches;

  function buildSprites() {
    sprites = HUES[theme].map((rgb) => [sprite(rgb, false), sprite(rgb, true)]);
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    w = Math.max(1, r.width);
    h = Math.max(1, r.height);
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    requestDraw();
  }

  // най-близките съседи в същото съзвездие → тънки „синапси“ (веднъж, при зареждане)
  function buildLinks() {
    links = [];
    if (points.length > 3000) return;
    const byCluster = new Map();
    points.forEach((p, i) => {
      if (!byCluster.has(p.c)) byCluster.set(p.c, []);
      byCluster.get(p.c).push(i);
    });
    for (const idx of byCluster.values()) {
      for (const i of idx) {
        const a = points[i];
        const near = idx
          .filter((j) => j !== i)
          .map((j) => [
            j,
            (points[j].x - a.x) ** 2 + (points[j].y - a.y) ** 2 + (points[j].z - a.z) ** 2,
          ])
          .sort((p, q) => p[1] - q[1])
          .slice(0, NEIGHBORS);
        for (const [j] of near) if (i < j) links.push([i, j]);
      }
    }
  }

  function camera(now) {
    let y = yaw;
    let p = pitch;
    let d = dist;
    if (fly) {
      const k = Math.min(1, (now - fly.t0) / FLY_MS);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      y = fly.from[0] + (fly.to[0] - fly.from[0]) * e;
      p = fly.from[1] + (fly.to[1] - fly.from[1]) * e;
      d = fly.from[2] + (fly.to[2] - fly.from[2]) * e;
      if (k >= 1) {
        [yaw, pitch, dist] = fly.to;
        fly = null;
      }
    }
    return [y, p, d];
  }

  function project(now) {
    const [y, p, d] = camera(now);
    const cy = Math.cos(y);
    const sy = Math.sin(y);
    const cp = Math.cos(p);
    const sp = Math.sin(p);
    const R = Math.min(w * 0.36, h * 0.62);
    const intro = introT0 ? Math.min(1, (now - introT0) / INTRO_MS) : 1;
    const ie = 1 - (1 - intro) ** 3;
    if (projected.length !== points.length * 4) projected = new Float32Array(points.length * 4);
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      // въртене: около Y (yaw), после около X (pitch); intro — от центъра навън
      const x0 = pt.x * ie;
      const y0 = pt.y * ie;
      const z0 = pt.z * ie;
      const x1 = x0 * cy - z0 * sy;
      const z1 = x0 * sy + z0 * cy;
      const y2 = y0 * cp - z1 * sp;
      const z2 = y0 * sp + z1 * cp;
      const f = d / (d + z2);
      projected[i * 4] = w / 2 + x1 * f * R;
      projected[i * 4 + 1] = h / 2 + y2 * f * R;
      projected[i * 4 + 2] = f;
      projected[i * 4 + 3] = z2;
    }
    return { R, f: (z) => d / (d + z), rot: [cy, sy, cp, sp], ie };
  }

  function draw(now) {
    ctx.clearRect(0, 0, w, h);
    if (!points.length) return;
    const view = project(now);
    const light = theme === 'light';
    ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

    // синапси — по един път на съзвездие
    const pathBy = new Map();
    for (const [i, j] of links) {
      const c = points[i].c;
      if (!pathBy.has(c)) pathBy.set(c, new Path2D());
      const path = pathBy.get(c);
      path.moveTo(projected[i * 4], projected[i * 4 + 1]);
      path.lineTo(projected[j * 4], projected[j * 4 + 1]);
    }
    ctx.lineWidth = 0.8;
    for (const [c, path] of pathBy) {
      ctx.strokeStyle = `rgba(${HUES[theme][c % HUES[theme].length]},${light ? 0.28 : 0.22})`;
      ctx.stroke(path);
    }

    // звездите — от далечните към близките
    const order = Array.from(points.keys()).sort(
      (a, b) => projected[b * 4 + 3] - projected[a * 4 + 3],
    );
    for (const i of order) {
      const p = points[i];
      const f = projected[i * 4 + 2];
      const on = !highlight || highlight.has(p.urlKey);
      const base = (p.kind === 'bookmark' ? 13 : 15) * f;
      const size = base * (on && highlight ? 1.9 : 1) * (i === hover ? 1.7 : 1);
      const depthA = Math.min(1, Math.max(0.25, (f - 0.55) * 1.6));
      ctx.globalAlpha = on ? depthA : depthA * 0.14;
      const sp = sprites[p.c % sprites.length][p.kind === 'bookmark' ? 1 : 0];
      ctx.drawImage(sp, projected[i * 4] - size / 2, projected[i * 4 + 1] - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // наведената звезда — пръстен
    if (hover >= 0) {
      ctx.strokeStyle = light ? 'rgba(27,26,43,0.7)' : 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(projected[hover * 4], projected[hover * 4 + 1], 9 * projected[hover * 4 + 2], 0, TAU);
      ctx.stroke();
    }

    // имената на съзвездията
    if (view.ie > 0.9) {
      const [cy, sy, cp, sp] = view.rot;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const c of clusters) {
        if (!c.label) continue;
        const x1 = c.x * cy - c.z * sy;
        const z1 = c.x * sy + c.z * cy;
        const y2 = c.y * cp - z1 * sp;
        const z2 = c.y * sp + z1 * cp;
        const f = view.f(z2);
        const x = w / 2 + x1 * f * view.R;
        const y = h / 2 + y2 * f * view.R - 18 * f;
        ctx.font = `600 ${Math.round(11 + 4 * f)}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
        ctx.globalAlpha = Math.min(0.95, Math.max(0.35, (f - 0.6) * 2));
        ctx.fillStyle = `rgb(${HUES[theme][c.id % HUES[theme].length]})`;
        ctx.shadowColor = light ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 6;
        ctx.fillText(c.label, x, y);
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }
  }

  function loop(ts) {
    raf = 0;
    const animating = !!fly || (introT0 && ts - introT0 < INTRO_MS);
    const spinning = moving() && !drag && ts - lastInput < IDLE_MS;
    if (ts - last >= FRAME_MS || animating) {
      const dt = last ? Math.min(100, ts - last) : 0;
      last = ts;
      if (spinning && !fly) yaw += dt * 0.00006;
      draw(ts);
    }
    if (animating || spinning || drag) raf = requestAnimationFrame(loop);
  }

  function requestDraw() {
    if (!raf) raf = requestAnimationFrame(loop);
  }

  function wake() {
    lastInput = performance.now();
    requestDraw();
  }

  function pick(mx, my) {
    let best = -1;
    let bestD = PICK_PX * PICK_PX;
    for (let i = 0; i < points.length; i++) {
      if (highlight && !highlight.has(points[i].urlKey)) continue;
      const dx = projected[i * 4] - mx;
      const dy = projected[i * 4 + 1] - my;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function showTip(i, mx, my) {
    if (i < 0) {
      tip.hidden = true;
      canvas.style.cursor = drag ? 'grabbing' : 'grab';
      return;
    }
    const p = points[i];
    tipTitle.textContent = p.title;
    let host = '';
    try {
      host = new URL(p.urlKey).hostname.replace(/^www\./, '');
    } catch {
      /* невалиден адрес — без домейн */
    }
    tipSub.textContent = [host, p.time ? new Date(p.time).toLocaleDateString() : '']
      .filter(Boolean)
      .join(' · ');
    tip.hidden = false;
    const tw = tip.offsetWidth;
    tip.style.insetInlineStart = '';
    tip.style.left = `${Math.min(w - tw - 8, Math.max(8, mx + 14))}px`;
    tip.style.top = `${Math.max(8, my - 46)}px`;
    canvas.style.cursor = 'pointer';
  }

  // --- вход ---
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0, yaw, pitch };
    fly = null;
    canvas.setPointerCapture(e.pointerId);
    wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      yaw = drag.yaw + dx * 0.008;
      pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + dy * 0.008));
      tip.hidden = true;
      wake();
      return;
    }
    const i = pick(mx, my);
    if (i !== hover) {
      hover = i;
      requestDraw();
    }
    showTip(i, mx, my);
    lastInput = performance.now();
    requestDraw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const wasClick = drag && drag.moved < 5;
    drag = null;
    canvas.releasePointerCapture?.(e.pointerId);
    if (wasClick && hover >= 0) onOpen?.(points[hover].urlKey);
    wake();
  });
  canvas.addEventListener('pointerleave', () => {
    hover = -1;
    tip.hidden = true;
    requestDraw();
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      dist = Math.max(1.4, Math.min(6, dist * (1 + Math.sign(e.deltaY) * 0.08)));
      fly = null;
      wake();
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', () => flyTo(0.6, -0.25, 2.7));
  // клавиатура: стрелки въртят, +/− приближават, Enter отваря наведената звезда
  canvas.addEventListener('keydown', (e) => {
    const step = 0.12;
    const keys = {
      ArrowLeft: () => (yaw -= step),
      ArrowRight: () => (yaw += step),
      ArrowUp: () => (pitch = Math.max(-1.3, pitch - step)),
      ArrowDown: () => (pitch = Math.min(1.3, pitch + step)),
      '+': () => (dist = Math.max(1.4, dist * 0.9)),
      '=': () => (dist = Math.max(1.4, dist * 0.9)),
      '-': () => (dist = Math.min(6, dist * 1.1)),
    };
    if (keys[e.key]) {
      e.preventDefault();
      fly = null;
      keys[e.key]();
      wake();
    } else if (e.key === 'Enter' && hover >= 0) onOpen?.(points[hover].urlKey);
  });

  new ResizeObserver(resize).observe(stage);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wake();
  });
  const onTheme = () => {
    theme = darkMq.matches ? 'dark' : 'light';
    buildSprites();
    requestDraw();
  };
  darkMq.addEventListener('change', onTheme);
  reduce.addEventListener('change', requestDraw);
  buildSprites();

  function flyTo(toYaw, toPitch, toDist) {
    const now = performance.now();
    const [y, p, d] = camera(now);
    // най-краткият път по кръга
    let target = toYaw;
    while (target - y > Math.PI) target -= TAU;
    while (y - target > Math.PI) target += TAU;
    if (!moving()) {
      yaw = target;
      pitch = toPitch;
      dist = toDist;
      fly = null;
      requestDraw();
      return;
    }
    fly = { t0: now, from: [y, p, d], to: [target, toPitch, toDist] };
    wake();
  }

  return {
    setData(data) {
      points = data.points || [];
      clusters = data.clusters || [];
      count.textContent = points.length ? String(data.total ?? points.length) : '';
      canvas.setAttribute(
        'aria-label',
        t('galaxyAria', [String(points.length), String(clusters.filter((c) => c.label).length)]),
      );
      empty.hidden = points.length >= 3;
      canvas.dataset.lit = String(points.length);
      buildLinks();
      introT0 = moving() ? performance.now() : 0;
      resize();
      wake();
    },
    // само тези звезди светят (null = всички); с fly — камерата лети към центъра им
    highlight(urlKeys, { fly: doFly = false } = {}) {
      highlight = urlKeys ? new Set(urlKeys) : null;
      // колко звезди светят — за тестовете и за инструментите (видимото е в самата картина)
      canvas.dataset.lit = String(
        highlight ? points.filter((p) => highlight.has(p.urlKey)).length : points.length,
      );
      if (doFly && highlight?.size) {
        const hit = points.filter((p) => highlight.has(p.urlKey));
        const c = hit
          .reduce((a, p) => [a[0] + p.x, a[1] + p.y, a[2] + p.z], [0, 0, 0])
          .map((v) => v / hit.length);
        // въртим така, че центърът да застане пред камерата (z → −), и приближаваме
        const toYaw = Math.atan2(-c[0], -c[2]);
        const r = Math.hypot(c[0], c[2]);
        const toPitch = Math.max(-1.2, Math.min(1.2, Math.atan2(-c[1], r) * 0.8));
        flyTo(toYaw, toPitch, 2.2);
      }
      wake();
    },
    setAnimate(on) {
      animateWanted = on;
      if (!moving()) introT0 = 0;
      requestDraw();
    },
  };
}
