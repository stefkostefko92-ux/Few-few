// Линията на курса в hero-то (SPEC инв. 76): canvas, никога SVG. Рисува се веднъж — линията минава през
// спирките и приключените стават зелени. При prefers-reduced-motion се показва направо крайното състояние.
(() => {
  const canvas = document.getElementById('route');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const stops = [
    { city: 'Sassuolo', time: '06:40', done: true },
    { city: 'Modena', time: '07:25', done: true },
    { city: 'Monteveglio', time: '08:00', done: true },
    { city: 'Bologna', time: '09:10', done: false, current: true },
    { city: 'Imola', time: '10:05', done: false },
  ];
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = getComputedStyle(document.documentElement);
  const color = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const C = {
    route: color('--route', '#c25400'),
    done: color('--done', '#1d7a46'),
    ink: color('--ink', '#13202b'),
    ink2: color('--ink-2', '#4a5866'),
    panel: color('--panel', '#ffffff'),
    line: color('--line', '#d9dfe5'),
  };

  let w = 0;
  let h = 0;
  function size() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // Точките на линията: лека вълна отляво надясно, спирките — равномерно по нея.
  function path() {
    const pts = [];
    const n = 120;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = 24 + t * (w - 48);
      const y = h * 0.62 - Math.sin(t * Math.PI * 1.6 + 0.4) * h * 0.18;
      pts.push([x, y]);
    }
    return pts;
  }

  function node(x, y, s, reached) {
    const r = 9;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = reached && s.done ? C.done : C.panel;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = reached && s.done ? C.done : C.route;
    ctx.stroke();
    if (reached && s.done) {
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x - 1, y + 3);
      ctx.lineTo(x + 4.5, y - 3.5);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = C.panel;
      ctx.stroke();
    }
    if (w < 560 && !(s.current || s === stops[0] || s === stops[stops.length - 1])) return;
    ctx.fillStyle = C.ink;
    ctx.font = '700 14px "Golos Text", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(s.city, x, y - 22);
    ctx.fillStyle = C.ink2;
    ctx.font = '400 13px "Golos Text", system-ui, sans-serif';
    ctx.fillText(s.time, x, y + 30);
  }

  function draw(progress) {
    ctx.clearRect(0, 0, w, h);
    const pts = path();
    const upto = Math.max(1, Math.floor(progress * (pts.length - 1)));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Цялата линия бледо — пътят напред; изминатото — с цвета на курса.
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.line;
    ctx.stroke();
    ctx.beginPath();
    pts.slice(0, upto + 1).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = 5;
    ctx.strokeStyle = C.route;
    ctx.stroke();
    stops.forEach((s, i) => {
      const at = Math.round((0.06 + (i / (stops.length - 1)) * 0.88) * (pts.length - 1));
      const [x, y] = pts[at];
      node(x, y, s, at <= upto);
    });
  }

  const FINAL = 0.06 + (3 / (stops.length - 1)) * 0.88;
  let done = false;
  function start() {
    size();
    if (reduce) {
      done = true;
      draw(FINAL);
      return;
    }
    const t0 = performance.now();
    const ms = 2200;
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      draw(eased * FINAL);
      if (k < 1) requestAnimationFrame(frame);
      else done = true;
    };
    requestAnimationFrame(frame);
  }

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      size();
      if (done) draw(FINAL);
    }, 120);
  });

  const fonts =
    document.fonts && document.fonts.load ? document.fonts.load('700 14px "Golos Text"') : null;
  (fonts || Promise.resolve()).then(start, start);
})();
