// „Мрежата на спомените“ — жив фон зад стъкления UI: всяка светеща точка е спомен,
// линиите са смисловите връзки помежду им. Докато търсиш, мрежата се свива към
// центъра (паметта „рови“); при резултати няколко спомена изплуват с бавно сияние.
//
// v2: ДЪЛБОЧИНА (3 слоя: далечни/средни/близки „боке“ спомени с паралакс по курсора),
// ГРАВИТАЦИЯ (курсорът е кладенец със завихряне, клик = ударна вълна), СИНАПСИ (светещи
// импулси тичат по връзките и прескачат от спомен на спомен), ХЪБОВЕ (по-ярки възли с
// ореол), НИШКИ (при резултати от спомените се протягат лъчи към картите им) и „голям
// взрив“ (bang) за welcome — мрежата избухва от логото и се наслагва по места.
//
// Canvas 2D, нула зависимости. Достъпност и производителност:
// - prefers-reduced-motion → ЕДИН статичен кадър, без цикъл (гейт преди старта);
// - настройка „Жив фон“ (WCAG 2.2.2) → същото: статика;
// - скрит таб/затворен popup → цикълът спира; DPR ≤ 2; спрайтове вместо градиенти;
// - сиянията са плавни (sin обвивка 1.6 сек, разредени ≥ 350 мс) — нула строб (WCAG 2.3.1).

const TAU = Math.PI * 2;
const LINK_BUCKETS = 6;
// движението е бавно — 30 кадъра/сек не се различават от 60, а цената е наполовина
const FRAME_MS = 1000 / 30;
// без мишка/клавиатура толкова време → мрежата замръзва (панелът стои отворен с
// часове докато четеш — постоянната анимация би харчила батерия за никого)
const IDLE_MS = 15000;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const lightScheme = matchMedia('(prefers-color-scheme: light)');

const PALETTES = {
  dark: {
    nodes: ['167,150,255', '94,234,212', '244,140,200'],
    aurora: ['124,92,255', '20,184,166', '219,70,180'],
    auroraAlpha: 0.3,
    link: '170,160,255',
    blend: 'lighter',
  },
  light: {
    nodes: ['98,78,230', '13,148,136', '214,60,150'],
    aurora: ['150,130,255', '45,212,191', '244,114,182'],
    auroraAlpha: 0.22,
    link: '88,70,210',
    blend: 'source-over',
  },
};

// предварително изрисувани светещи точки — drawImage е много по-евтино от градиент на кадър
function makeSprite(rgb) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.18, `rgba(${rgb},0.85)`);
  grad.addColorStop(0.45, `rgba(${rgb},0.18)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut4 = (p) => 1 - Math.pow(1 - clamp01(p), 4);
// слоеве по дълбочина: далечни (много, бледи, бавни) → близки (малко, едри, бързи)
const DEPTHS = [0.3, 0.62, 1];
const BANG_MS = 2600;
const TETHER_MS = 2600;
const MAX_PULSES = 9;

export function startNebula(canvas, { animate = true } = {}) {
  const ctx = canvas.getContext('2d');
  const noop = { focus() {}, surface() {}, setMemories() {}, setAnimate() {}, bang() {} };
  if (!ctx) return noop;

  let w = 0;
  let h = 0;
  let dpr = 1;
  let palette = PALETTES[lightScheme.matches ? 'light' : 'dark'];
  let sprites = palette.nodes.map(makeSprite);
  let nodes = [];
  let targetCount = 0;
  let flares = [];
  let waves = [];
  let tethers = [];
  let pulses = [];
  let nextPulse = 0;
  let bangState = null;
  let bangEnergy = 0;
  const par = { x: 0, y: 0 }; // изгладен паралакс от курсора (-0.5..0.5)
  let focus = 0;
  let focusTarget = 0;
  let pointer = null;
  let raf = 0;
  let last = 0;
  let t = 0;
  let animateWanted = animate;
  let lastActivity = performance.now();
  const linkPaths = Array.from({ length: LINK_BUCKETS }, () => []);
  const blobs = [0, 1, 2].map((i) => ({
    color: i,
    ax: rand(0.15, 0.35),
    ay: rand(0.12, 0.3),
    fx: rand(0.03, 0.06),
    fy: rand(0.025, 0.05),
    p: rand(0, TAU),
  }));

  const moving = () => animateWanted && !reduceMotion.matches;

  function makeNode(fadeIn) {
    const q = Math.random();
    const z = q < 0.45 ? DEPTHS[0] : q < 0.8 ? DEPTHS[1] : DEPTHS[2];
    const sp = 0.5 + z * 0.9; // близките се движат по-бързо
    return {
      x: rand(0, w),
      y: rand(0, h),
      vx: rand(-9, 9) * sp,
      vy: rand(-7, 7) * sp,
      ix: 0, // импулс от ударна вълна — затихва сам
      iy: 0,
      ox: 0, // отместване от „взрива“ при welcome
      oy: 0,
      sx: 0, // екранна позиция (с паралакс) — смята се в draw
      sy: 0,
      z,
      hub: z > 0.5 && Math.random() < 0.1,
      r: rand(0.9, 2.4),
      c: Math.random() < 0.62 ? 0 : Math.random() < 0.75 ? 1 : 2,
      f: rand(0.6, 1.5),
      p: rand(0, TAU),
      delay: rand(0, 700),
      vis: 1,
      life: fadeIn ? 0 : 1, // 0→1 плавно появяване при нов спомен
      boost: 0,
      ping: 0,
    };
  }

  function areaMax() {
    return Math.max(18, Math.min(120, Math.round((w * h) / 9000)));
  }

  function resize() {
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    // фонът е мек — на големи страници се рисува в по-ниска вътрешна резолюция и
    // CSS го разтяга (растеризацията пада ~2.5×); малкият popup остава остър
    const big = w * h > 400_000;
    dpr = Math.min(window.devicePixelRatio || 1, 2) * (big ? 0.62 : 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!targetCount) targetCount = Math.round(areaMax() * 0.7);
    targetCount = Math.min(targetCount, areaMax());
    while (nodes.length < targetCount) nodes.push(makeNode(false));
    if (nodes.length > targetCount) nodes.length = targetCount;
    for (const n of nodes) {
      n.x = Math.min(n.x, w);
      n.y = Math.min(n.y, h);
    }
    if (!moving()) draw(0);
  }

  // Аврората е мека и бавна → рисува се в 1/6 резолюция и се разтяга с
  // изглаждане: пълноекранните градиенти бяха най-скъпата част от кадъра.
  const aurora = document.createElement('canvas');
  const actx = aurora.getContext('2d');
  const AURORA_SCALE = 6;

  function drawAurora() {
    const aw = Math.max(1, Math.ceil(w / AURORA_SCALE));
    const ah = Math.max(1, Math.ceil(h / AURORA_SCALE));
    if (aurora.width !== aw || aurora.height !== ah) {
      aurora.width = aw;
      aurora.height = ah;
    }
    actx.globalCompositeOperation = 'source-over';
    actx.clearRect(0, 0, aw, ah);
    actx.globalCompositeOperation = palette.blend;
    const R = Math.max(aw, ah) * 0.75;
    for (const b of blobs) {
      // първият облак леко следва курсора — светлината „гледа“ накъдето гледаш
      const follow = b.color === 0 ? 0.16 : 0.06;
      const x = aw * (0.5 + b.ax * Math.sin(t * b.fx * TAU + b.p) + par.x * follow * 2);
      const y = ah * (0.4 + b.ay * Math.cos(t * b.fy * TAU + b.p * 1.3) + par.y * follow * 2);
      const grad = actx.createRadialGradient(x, y, 0, x, y, R);
      const rgb = palette.aurora[b.color];
      const a = palette.auroraAlpha * (0.75 + 0.25 * focus + 0.28 * bangEnergy);
      grad.addColorStop(0, `rgba(${rgb},${a})`);
      grad.addColorStop(0.55, `rgba(${rgb},${a * 0.25})`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      actx.fillStyle = grad;
      actx.fillRect(0, 0, aw, ah);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(aurora, 0, 0, w, h);
  }

  // най-близкият „гол“ спомен до точка — за нишките към резултатите
  function pickNear(x, y, rect, used) {
    let best = null;
    let bestD = Infinity;
    for (const n of nodes) {
      if (used.has(n) || n.life < 0.5) continue;
      let d = Math.hypot(n.sx - x, n.sy - y);
      // възел зад самата карта не се вижда — предпочитаме такива отстрани
      if (rect && n.sx > rect.left && n.sx < rect.right) d += 400;
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  function neighbour(a, exclude) {
    const L2 = 170 * 170;
    let pick = null;
    let seen = 0;
    for (const n of nodes) {
      if (n === a || n === exclude || Math.abs(n.z - a.z) > 0.4 || n.life < 0.8) continue;
      const dx = n.x - a.x;
      const dy = n.y - a.y;
      if (dx * dx + dy * dy > L2) continue;
      if (Math.random() * ++seen < 1) pick = n; // reservoir: равномерен избор
    }
    return pick;
  }

  function draw(dt) {
    t += dt;
    const now = performance.now();
    focus += (focusTarget - focus) * Math.min(1, dt * 2.5);

    // паралаксът е изгладен — рязко движение на курсора не друса сцената
    const kp = Math.min(1, dt * 3.2);
    par.x += ((pointer ? pointer.x / w - 0.5 : 0) - par.x) * kp;
    par.y += ((pointer ? pointer.y / h - 0.5 : 0) - par.y) * kp;
    const PAR = Math.min(58, Math.min(w, h) * 0.16);

    // голям взрив: прогрес 0..1; енергията тласка аврората
    let bangE = 0;
    if (bangState) {
      const pb = (now - bangState.t0) / (BANG_MS + 900);
      if (pb >= 1) bangState = null;
      else bangE = Math.sin(Math.PI * clamp01(pb));
    }
    bangEnergy = bangE;

    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    drawAurora();

    const cx = w / 2;
    const cy = h * 0.42;
    for (const n of nodes) {
      if (dt) {
        // търсене: паметта се свива към центъра
        n.vx += (cx - n.x) * 0.06 * focus * dt;
        n.vy += (cy - n.y) * 0.06 * focus * dt;
        if (pointer) {
          // курсорът е гравитационен кладенец: привлича и леко завихря (орбита)
          const dx = pointer.x - n.x;
          const dy = pointer.y - n.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < 190 * 190) {
            const g = (1 - Math.sqrt(d2) / 190) * (0.4 + 0.6 * n.z);
            n.vx += (dx * 0.5 - dy * 0.35) * g * dt;
            n.vy += (dy * 0.5 + dx * 0.35) * g * dt;
          }
        }
        const speed = Math.hypot(n.vx, n.vy);
        const max = (14 + 40 * focus) * (0.5 + n.z * 0.7);
        if (speed > max) {
          n.vx *= max / speed;
          n.vy *= max / speed;
        }
        const decay = Math.exp(-dt * 2.2);
        n.ix *= decay;
        n.iy *= decay;
        n.x += (n.vx + n.ix) * dt;
        n.y += (n.vy + n.iy) * dt;
        if (n.x < -20) n.x = w + 20;
        else if (n.x > w + 20) n.x = -20;
        if (n.y < -20) n.y = h + 20;
        else if (n.y > h + 20) n.y = -20;
        n.life = Math.min(1, n.life + dt * 0.8);
        n.ping *= Math.exp(-dt * 2.4);
      }
      // „взрив“: възелът се носи от логото към мястото си (ease-out), закъснение по възел
      if (bangState) {
        const e = easeOut4((now - bangState.t0 - n.delay) / BANG_MS);
        n.ox = (bangState.x - n.x) * (1 - e);
        n.oy = (bangState.y - n.y) * (1 - e);
        n.vis = clamp01((now - bangState.t0 - n.delay) / 500);
      } else if (n.vis < 1 || n.ox || n.oy) {
        n.vis = 1;
        n.ox = n.oy = 0;
      }
      n.sx = n.x + n.ox - par.x * PAR * (n.z - 0.45) * 2;
      n.sy = n.y + n.oy - par.y * PAR * (n.z - 0.45) * 2;
    }

    // връзки: смисловата мрежа — по-гъста и по-ярка, докато паметта търси.
    // Прозрачността се квантува в LINK_BUCKETS пакета → по един stroke() на пакет
    // вместо стотици отделни щрихи на кадър. Свързват се само близки по дълбочина.
    const L = Math.min(150, Math.max(90, Math.min(w, h) * 0.32)) * (1 + 0.5 * focus);
    const L2 = L * L;
    const peak = 0.18 + 0.34 * focus + 0.2 * bangE;
    for (const path of linkPaths) path.length = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        if (Math.abs(a.z - b.z) > 0.4) continue;
        const dx = a.sx - b.sx;
        const dy = a.sy - b.sy;
        const d2 = dx * dx + dy * dy;
        if (d2 > L2) continue;
        const k = 1 - Math.sqrt(d2) / L;
        const strength =
          k *
          k *
          Math.min(a.life * a.vis, b.life * b.vis) *
          (0.45 + 0.55 * Math.min(a.z, b.z) + (a.hub || b.hub ? 0.35 : 0));
        const bucket = Math.min(LINK_BUCKETS - 1, Math.floor(strength * LINK_BUCKETS));
        if (strength > 0.04) linkPaths[bucket].push(a.sx, a.sy, b.sx, b.sy);
      }
      if (pointer) {
        const d = Math.hypot(a.sx - pointer.x, a.sy - pointer.y);
        if (d < 150) {
          const strength = (1 - d / 150) * 1.5 * a.life * a.vis;
          const bucket = Math.min(LINK_BUCKETS - 1, Math.floor(strength * LINK_BUCKETS));
          linkPaths[bucket].push(a.sx, a.sy, pointer.x, pointer.y);
        }
      }
    }
    ctx.globalCompositeOperation = palette.blend;
    ctx.lineWidth = 0.75;
    for (let bkt = 0; bkt < LINK_BUCKETS; bkt++) {
      const segs = linkPaths[bkt];
      if (!segs.length) continue;
      ctx.strokeStyle = `rgba(${palette.link},${((bkt + 0.5) / LINK_BUCKETS) * peak})`;
      ctx.beginPath();
      for (let s = 0; s < segs.length; s += 4) {
        ctx.moveTo(segs[s], segs[s + 1]);
        ctx.lineTo(segs[s + 2], segs[s + 3]);
      }
      ctx.stroke();
    }

    // ореол на курсора — „сондата“, с която паметта се опипва
    if (pointer) {
      ctx.globalAlpha = 0.4;
      ctx.drawImage(sprites[0], pointer.x - 70, pointer.y - 70, 140, 140);
      ctx.globalAlpha = 1;
    }

    // ударни вълни (клик/взрив): мек пръстен, плавно затихващ
    waves = waves.filter((wv) => now - wv.t0 < wv.dur);
    for (const wv of waves) {
      const p = clamp01((now - wv.t0) / wv.dur);
      if (p <= 0) continue;
      ctx.strokeStyle = `rgba(${palette.nodes[wv.c]},${wv.a * (1 - p) * (1 - p)})`;
      ctx.lineWidth = 1.4 + 2 * (1 - p);
      ctx.beginPath();
      ctx.arc(wv.x, wv.y, 10 + wv.maxR * easeOut4(p), 0, TAU);
      ctx.stroke();
    }

    // сияния на изплуващите спомени: плавна sin обвивка, никога рязко
    flares = flares.filter((f) => now - f.t0 < 1600);
    for (const n of nodes) n.boost = 0;
    for (const f of flares) {
      const p = Math.max(0, (now - f.t0) / 1600);
      const env = Math.sin(Math.PI * p);
      f.node.boost = Math.max(f.node.boost, env);
      ctx.strokeStyle = `rgba(${palette.nodes[f.node.c]},${0.4 * (1 - p)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(f.node.sx, f.node.sy, 4 + 34 * p, 0, TAU);
      ctx.stroke();
    }

    // нишки: от изплувалия спомен към картата му (крива, която „расте“ и бледнее)
    tethers = tethers.filter((th) => now - th.t0 < TETHER_MS);
    for (const th of tethers) {
      const p = clamp01((now - th.t0) / TETHER_MS);
      const grow = easeOut4(p / 0.32);
      const fade = p < 0.32 ? 1 : 1 - (p - 0.32) / 0.68;
      const x0 = th.node.sx;
      const y0 = th.node.sy;
      const mx = (x0 + th.ax) / 2 + (y0 - th.ay) * 0.22;
      const my = (y0 + th.ay) / 2 + (th.ax - x0) * 0.22;
      const rgb = palette.nodes[th.node.c];
      const g = ctx.createLinearGradient(x0, y0, th.ax, th.ay);
      g.addColorStop(0, `rgba(${rgb},${0.3 * fade})`);
      g.addColorStop(1, `rgba(${rgb},${fade})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      const STEPS = 18;
      for (let s = 1; s <= STEPS; s++) {
        const u = (s / STEPS) * grow;
        const iu = 1 - u;
        ctx.lineTo(
          iu * iu * x0 + 2 * iu * u * mx + u * u * th.ax,
          iu * iu * y0 + 2 * iu * u * my + u * u * th.ay,
        );
      }
      ctx.stroke();
      if (grow > 0.9) {
        ctx.globalAlpha = Math.min(1, fade * 0.9);
        ctx.drawImage(sprites[th.node.c], th.ax - 36, th.ay - 36, 72, 72);
        ctx.globalAlpha = 1;
      }
    }

    // синапси: светещи импулси тичат по връзките и прескачат от спомен на спомен.
    // Нови — не по-често от 1 на 350 мс (нула строб); всеки импулс е малко петно.
    if (dt && now >= nextPulse && pulses.length < MAX_PULSES && nodes.length > 4) {
      nextPulse = now + (focus > 0.5 ? 380 : 900) + rand(0, 400);
      const a = nodes[(Math.random() * nodes.length) | 0];
      const b = a.life > 0.9 ? neighbour(a, null) : null;
      if (b) pulses.push({ a, b, p: 0, hops: 0 });
    }
    if (dt) {
      const speed = 0.7 + 0.5 * focus;
      pulses = pulses.filter((pl) => {
        pl.p += dt * speed;
        if (pl.p < 1) return true;
        pl.b.ping = 1;
        if (++pl.hops >= 5) return false;
        const nx = neighbour(pl.b, pl.a);
        if (!nx) return false;
        pl.a = pl.b;
        pl.b = nx;
        pl.p = 0;
        return true;
      });
    }

    for (const n of nodes) {
      const tw = 0.55 + 0.45 * Math.sin(t * n.f + n.p);
      const near = pointer
        ? Math.max(0, 1 - Math.hypot(n.sx - pointer.x, n.sy - pointer.y) / 170)
        : 0;
      const depthDim = 0.4 + 0.6 * n.z;
      const glow =
        (0.4 + 0.6 * tw) *
        depthDim *
        n.life *
        n.vis *
        (1 + n.boost * 1.6 + near * 0.9 + n.ping * 0.7);
      let size = (n.r * 9 * (0.55 + 0.9 * n.z) + n.boost * 26 + n.ping * 8) * (0.85 + 0.15 * tw);
      if (n.hub) size *= 1.45;
      ctx.globalAlpha = Math.min(1, glow);
      if (n.z === 1) {
        // близкият слой — едро мъгляво боке, не точка
        ctx.drawImage(sprites[n.c], n.sx - size * 0.9, n.sy - size * 0.9, size * 1.8, size * 1.8);
        ctx.globalAlpha = Math.min(1, glow * 1.4);
        ctx.drawImage(
          sprites[n.c],
          n.sx - size * 0.22,
          n.sy - size * 0.22,
          size * 0.44,
          size * 0.44,
        );
      } else {
        ctx.drawImage(sprites[n.c], n.sx - size / 2, n.sy - size / 2, size, size);
      }
      if (n.hub) {
        // хъб: широк ореол + тънък пръстен
        ctx.globalAlpha = Math.min(1, 0.3 * n.life * n.vis * (0.6 + 0.4 * tw));
        ctx.drawImage(sprites[n.c], n.sx - size * 1.3, n.sy - size * 1.3, size * 2.6, size * 2.6);
        ctx.globalAlpha = Math.min(1, 0.35 * n.life * n.vis);
        ctx.strokeStyle = `rgba(${palette.nodes[n.c]},0.6)`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, size * 0.42, 0, TAU);
        ctx.stroke();
      }
    }

    for (const pl of pulses) {
      const e = pl.p * pl.p * (3 - 2 * pl.p);
      const env = Math.sin(Math.PI * pl.p);
      const x = pl.a.sx + (pl.b.sx - pl.a.sx) * e;
      const y = pl.a.sy + (pl.b.sy - pl.a.sy) * e;
      const e2 = Math.max(0, e - 0.14);
      ctx.globalAlpha = 0.35 * env;
      ctx.drawImage(
        sprites[pl.a.c],
        pl.a.sx + (pl.b.sx - pl.a.sx) * e2 - 7,
        pl.a.sy + (pl.b.sy - pl.a.sy) * e2 - 7,
        14,
        14,
      );
      ctx.globalAlpha = 0.95 * env;
      ctx.drawImage(sprites[pl.a.c], x - 11, y - 11, 22, 22);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function frame(ts) {
    if (ts - lastActivity > IDLE_MS && focusTarget === 0 && !flares.length && !bangState) {
      raf = 0; // заспива с последния кадър на екрана; събужда се от wake()
      return;
    }
    raf = requestAnimationFrame(frame);
    if (last && ts - last < FRAME_MS - 2) return;
    const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
    last = ts;
    draw(dt);
  }

  function start() {
    if (raf || !moving() || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function refreshMode() {
    if (moving()) start();
    else {
      stop();
      bangState = null; // недовършен „взрив“ не бива да замръзне насред полет
      waves = [];
      tethers = [];
      pulses = [];
      draw(0); // статичен кадър — reduced-motion/изключен „Жив фон“
    }
  }

  function wake() {
    lastActivity = performance.now();
    start();
  }

  window.addEventListener('resize', resize, { passive: true });
  // клик = ударна вълна: спомените наоколо се отблъскват и пръстен се разстила
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!moving()) return;
      waves.push({
        x: e.clientX,
        y: e.clientY,
        t0: performance.now(),
        dur: 1100,
        maxR: 220,
        a: 0.32,
        c: 0,
      });
      for (const n of nodes) {
        const dx = n.sx - e.clientX;
        const dy = n.sy - e.clientY;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 260) {
          const f = (1 - d / 260) * 150 * (0.4 + 0.6 * n.z);
          n.ix += (dx / d) * f;
          n.iy += (dy / d) * f;
        }
      }
    },
    { passive: true },
  );
  for (const type of ['pointerdown', 'keydown', 'wheel', 'focus']) {
    window.addEventListener(type, wake, { passive: true });
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  reduceMotion.addEventListener('change', refreshMode);
  lightScheme.addEventListener('change', () => {
    palette = PALETTES[lightScheme.matches ? 'light' : 'dark'];
    sprites = palette.nodes.map(makeSprite);
    if (!moving()) draw(0);
  });
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      wake();
    },
    { passive: true },
  );
  document.addEventListener('pointerleave', () => (pointer = null));

  resize();
  refreshMode();

  return {
    // паметта „рови“ — мрежата се свива и връзките светват
    focus(on) {
      focusTarget = on ? 1 : 0;
      wake();
      if (!moving()) draw(0);
    },
    // n спомена изплуват — разредени ≥ 350 мс (под 3 събития/сек). С rects (екранните
    // правоъгълници на картите) от всеки спомен се протяга нишка до картата му.
    surface(n, rects) {
      if (!moving() || !nodes.length) return;
      wake();
      const count = Math.min(n, 6);
      const used = new Set();
      const picks = [];
      for (let i = 0; i < count; i++) {
        const r = rects?.[i];
        const node = r
          ? pickNear(r.left + r.width * 0.5, r.top + Math.min(30, r.height / 2), r, used)
          : [...nodes].sort(() => Math.random() - 0.5).find((x) => !used.has(x));
        if (!node) break;
        used.add(node);
        picks.push({ node, r });
      }
      picks.forEach(({ node, r }, i) => {
        setTimeout(() => {
          const t0 = performance.now();
          flares.push({ node, t0 });
          if (!r) return;
          const side = node.sx < r.left + r.width / 2 ? r.left : r.right;
          tethers.push({ node, t0, ax: side, ay: r.top + Math.min(30, r.height / 2) });
        }, i * 350);
      });
    },
    // „голям взрив“: мрежата избухва от точка (логото) и се наслагва по места ~2.6 сек.
    // Само при разрешено движение; иначе статичният кадър е вече окончателният.
    bang(x, y) {
      if (!moving() || !nodes.length) return;
      const t0 = performance.now();
      bangState = { x, y, t0 };
      waves.push({ x, y, t0, dur: 2400, maxR: Math.max(w, h) * 0.55, a: 0.3, c: 0 });
      waves.push({ x, y, t0: t0 + 280, dur: 2400, maxR: Math.max(w, h) * 0.55, a: 0.22, c: 1 });
      lastActivity = t0;
      start();
    },
    // броят точки следва реалния брой спомени върху „прах“ (~40% от тавана за
    // площта) — иначе с 5 спомена мрежата е по-рядка от празната welcome страница
    setMemories(count) {
      const dust = Math.max(14, Math.round(areaMax() * 0.4));
      targetCount = Math.min(areaMax(), dust + count);
      while (nodes.length < targetCount) nodes.push(makeNode(moving()));
      if (nodes.length > targetCount) nodes.length = targetCount;
      if (!moving()) draw(0);
    },
    setAnimate(on) {
      animateWanted = on;
      refreshMode();
    },
  };
}
