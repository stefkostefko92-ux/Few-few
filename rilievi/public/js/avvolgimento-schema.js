// The drawing of the wrap angle (views/argano/_avvolgimento.ejs). The shapes come ready from the server
// (src/argano/schema-avvolgimento.ts — the same ones the PDF draws): this file only paints them on the canvas in
// the colours of the theme and lights up the measure of the field being filled (A, calata, D1, D2, the angle).
// Nothing is computed here. Without JavaScript the canvas shows its description in words.
(() => {
  'use strict';

  const canvas = document.querySelector('.avvolgimento__schema canvas[data-schema]');
  if (!(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const TIPI = new Set(['linea', 'cerchio', 'arco', 'punto', 'testo']);
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const isPunto = (p) => Array.isArray(p) && p.length === 2 && p.every(isNum);
  const valido = (s) =>
    s !== null &&
    typeof s === 'object' &&
    isNum(s.larghezza) &&
    isNum(s.altezza) &&
    s.larghezza > 0 &&
    s.altezza > 0 &&
    Array.isArray(s.elementi) &&
    s.elementi.every(
      (e) =>
        e &&
        TIPI.has(e.tipo) &&
        (e.tipo !== 'linea' || (isPunto(e.da) && isPunto(e.a))) &&
        (e.tipo !== 'cerchio' || (isPunto(e.c) && isNum(e.r))) &&
        (e.tipo !== 'arco' || (isPunto(e.c) && isNum(e.r) && isNum(e.da) && isNum(e.a))) &&
        (e.tipo !== 'punto' || isPunto(e.p)) &&
        (e.tipo !== 'testo' ||
          (isPunto(e.p) && Array.isArray(e.righe) && e.righe.every((r) => typeof r === 'string'))),
    ) &&
    s.campi !== null &&
    typeof s.campi === 'object' &&
    Object.values(s.campi).every(
      (lista) => Array.isArray(lista) && lista.every((c) => typeof c === 'string'),
    );

  let schema;
  try {
    schema = JSON.parse(canvas.dataset.schema || '');
  } catch {
    return;
  }
  if (!valido(schema)) return;

  // Line widths and arrows in CSS pixels: they do not follow the scale of the drawing.
  const SPESSORE = { fune: 2.25, puleggia: 1.5, raggio: 1, asse: 1, quota: 1, angolo: 1.25 };
  const FRECCIA = { lungo: 7, mezzo: 3 };
  const ALLINEA = { sinistra: 'left', centro: 'center', destra: 'right' };
  let attive = new Set();
  let richiesta = 0;

  const freccia = (da, punta) => {
    const l = Math.hypot(punta[0] - da[0], punta[1] - da[1]);
    if (!l) return;
    const ux = (punta[0] - da[0]) / l;
    const uy = (punta[1] - da[1]) / l;
    const bx = punta[0] - ux * FRECCIA.lungo;
    const by = punta[1] - uy * FRECCIA.lungo;
    ctx.beginPath();
    ctx.moveTo(punta[0], punta[1]);
    ctx.lineTo(bx - uy * FRECCIA.mezzo, by + ux * FRECCIA.mezzo);
    ctx.lineTo(bx + uy * FRECCIA.mezzo, by - ux * FRECCIA.mezzo);
    ctx.closePath();
    ctx.fill();
  };

  const disegna = () => {
    richiesta = 0;
    const w = canvas.clientWidth;
    if (!w) return; // hidden: the machine room is not on top
    const h = (w * schema.altezza) / schema.larghezza;
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const css = getComputedStyle(canvas);
    const fg = css.getPropertyValue('--fg').trim() || '#000000';
    const muted = css.getPropertyValue('--muted').trim() || '#555555';
    const famiglia = css.fontFamily || 'sans-serif';
    const corpo = w < 400 ? 12 : 13;
    const k = w / schema.larghezza;
    const p = (q) => [q[0] * k, q[1] * k];
    const acceso = (e) => Boolean(e.chiave) && attive.has(e.chiave);
    // With a field in focus its measure is black and bold, the other measures go grey.
    const colore = (e) => {
      if (acceso(e)) return fg;
      if (e.ruolo === 'asse' || e.ruolo === 'raggio' || e.chiave === 'nota') return muted;
      if (attive.size && e.chiave) return muted;
      return fg;
    };

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const e of schema.elementi) {
      ctx.strokeStyle = colore(e);
      ctx.fillStyle = colore(e);
      if (e.tipo === 'punto') {
        const [x, y] = p(e.p);
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, 2 * Math.PI);
        ctx.fill();
        continue;
      }
      if (e.tipo === 'testo') {
        ctx.font = `${acceso(e) ? '700 ' : ''}${corpo}px ${famiglia}`;
        ctx.textAlign = ALLINEA[e.allinea] || 'left';
        ctx.textBaseline = 'middle';
        const riga = corpo * 1.2;
        const [x, y] = p(e.p);
        const tot = riga * e.righe.length;
        const alto = e.base === 'alto' ? y : e.base === 'centro' ? y - tot / 2 : y - tot;
        e.righe.forEach((testo, i) => ctx.fillText(testo, x, alto + riga * (i + 0.5)));
        continue;
      }
      ctx.lineWidth = (SPESSORE[e.ruolo] || 1) + (acceso(e) ? 1.5 : 0);
      ctx.setLineDash(e.ruolo === 'asse' ? [4, 3] : []);
      ctx.beginPath();
      if (e.tipo === 'linea') {
        const [da, a] = [p(e.da), p(e.a)];
        ctx.moveTo(da[0], da[1]);
        ctx.lineTo(a[0], a[1]);
        ctx.stroke();
        if (e.frecce) {
          freccia(da, a);
          freccia(a, da);
        }
      } else if (e.tipo === 'cerchio') {
        const [x, y] = p(e.c);
        ctx.arc(x, y, e.r * k, 0, 2 * Math.PI);
        ctx.stroke();
      } else {
        const [x, y] = p(e.c);
        ctx.arc(x, y, e.r * k, e.da, e.a, false);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
  };

  const ridisegna = () => {
    if (!richiesta) richiesta = requestAnimationFrame(disegna);
  };

  const guida = document.querySelector('[data-avv-guida]');
  if (guida) guida.hidden = false;

  const form = canvas.closest('form');
  if (form) {
    form.addEventListener('focusin', (event) => {
      const t = event.target;
      const lista = t && typeof t.name === 'string' ? schema.campi[t.name] : undefined;
      attive = new Set(Array.isArray(lista) ? lista : []);
      ridisegna();
    });
    form.addEventListener('focusout', () => {
      // Focus moving to another field of the form comes back as focusin right after.
      setTimeout(() => {
        if (form.contains(document.activeElement)) return;
        attive = new Set();
        ridisegna();
      }, 0);
    });
  }

  if ('ResizeObserver' in window) new ResizeObserver(ridisegna).observe(canvas);
  else window.addEventListener('resize', ridisegna);
  // The theme: the system scheme, the choice in the profile, the custom colours.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ridisegna);
  new MutationObserver(ridisegna).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'class'],
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ridisegna, () => {});
  ridisegna();
})();
