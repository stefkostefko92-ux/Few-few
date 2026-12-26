/*
 * Начална страница (витрина): линиите между полетата на фактурата и XML-а, „Покажи отново“, линията до
 * 01.07.2028 по скрола и разкриването на секциите. Съдържанието е пълно и без този файл; при
 * `prefers-reduced-motion: reduce` не се движи нищо (линиите са начертани в крайния си вид).
 * Само външен файл (CSP): стиловете се пипат през CSSOM (`style.setProperty`), не през атрибут.
 */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  // 1. „Живата фактура“: линия от всяко поле до номера му в XML (само на широк екран, където са един до друг).
  // Линиите са <canvas>: чертаят се с кубична крива от полето към реда; ~2,5 с веднъж, при
  // prefers-reduced-motion — веднага в крайния вид. „Покажи отново“ пуска същото движение.
  const stage = $('[data-stage]');
  if (stage) {
    stage.classList.add('is-js');
    const wire = $('[data-wire]', stage);
    const grid = $('.stage-grid', stage);
    const inv = $('[data-inv]', stage);
    const xml = $('[data-xml]', stage);
    const wide = matchMedia('(min-width: 72rem)');
    const pairs = [];
    $$('[data-bt]', inv).forEach((a) => {
      const b = $(`.xl[data-bt="${a.dataset.bt}"]`, xml);
      if (b) pairs.push({ a, b });
    });
    let progress = reduce ? 1 : 0;
    let raf = 0;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const bez = (t, p0, p1, p2, p3) =>
      Math.pow(1 - t, 3) * p0 +
      3 * Math.pow(1 - t, 2) * t * p1 +
      3 * (1 - t) * t * t * p2 +
      t * t * t * p3;
    const draw = () => {
      if (!wide.matches) return;
      const g = grid.getBoundingClientRect();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(g.width * d);
      const h = Math.round(g.height * d);
      if (wire.width !== w || wire.height !== h) {
        wire.width = w;
        wire.height = h;
      }
      const x = wire.getContext('2d');
      x.clearRect(0, 0, w, h);
      const color = getComputedStyle(document.documentElement)
        .getPropertyValue('--intaglio')
        .trim();
      const x0 = inv.getBoundingClientRect().right - g.left;
      const x1 = xml.getBoundingClientRect().left - g.left;
      x.lineWidth = 1.25 * d;
      x.strokeStyle = color;
      x.fillStyle = color;
      pairs.forEach(({ a, b }, n) => {
        // Всяка линия тръгва 0,22 s след предишната и расте 0,55 s (от общите 2,5 s).
        const q = ease(Math.min(1, Math.max(0, (progress * 2.5 - 0.5 - n * 0.22) / 0.55)));
        if (q <= 0) return;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const y0 = ra.top + ra.height / 2 - g.top;
        const y1 = rb.top + rb.height / 2 - g.top;
        const dx = (x1 - x0) / 2;
        x.globalAlpha = 0.75;
        x.beginPath();
        for (let i = 0; i <= 40; i++) {
          const t = (i / 40) * q;
          const X = bez(t, x0, x0 + dx, x1 - dx, x1) * d;
          const Y = bez(t, y0, y0, y1, y1) * d;
          if (i) x.lineTo(X, Y);
          else x.moveTo(X, Y);
        }
        x.stroke();
        x.globalAlpha = 1;
        [
          [x0, y0],
          [x1, y1],
        ].forEach(([cx, cy], k) => {
          if (k && q < 1) return;
          x.beginPath();
          x.arc(cx * d, cy * d, 2.5 * d, 0, Math.PI * 2);
          x.fill();
        });
      });
    };
    const run = () => {
      cancelAnimationFrame(raf);
      // Тесен екран: линии няма — без празен цикъл от кадри (Скоростника, 16.12.2026); при разширяване `later`.
      if (reduce || !wide.matches) {
        progress = 1;
        draw();
        return;
      }
      let t0 = 0;
      const tick = (now) => {
        if (!t0) t0 = now;
        progress = Math.min(1, (now - t0) / 2500);
        draw();
        if (progress < 1) raf = requestAnimationFrame(tick);
      };
      progress = 0;
      raf = requestAnimationFrame(tick);
    };
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        draw();
      });
    };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', later);
    run();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
    if ('ResizeObserver' in window) new ResizeObserver(later).observe(grid);
    else addEventListener('resize', later);
    const replay = $('[data-replay]', stage);
    if (replay) {
      replay.addEventListener('click', () => {
        stage.classList.add('rst');
        void stage.offsetWidth;
        stage.classList.remove('rst');
        run();
      });
    }
  }

  // 2. Пътят до 01.07.2028: линията расте със скрола; етапите светват, когато я стигне.
  const road = $('[data-road]');
  if (road && !reduce && 'IntersectionObserver' in window) {
    const fill = $('[data-fill]', road);
    const rail = $('.road-rail', road);
    const items = $$('[data-rd]', road);
    road.classList.add('road-live');
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const top = 0.4 * rem;
    const dotY = (li) => li.offsetTop + 0.75 * rem;
    const len = () => dotY(items[items.length - 1]) - top;
    const update = () => {
      const r = road.getBoundingClientRect();
      const end = Math.min(Math.max(innerHeight * 0.6 - r.top, top), top + len());
      rail.style.setProperty('height', `${len()}px`);
      fill.style.setProperty('--p', ((end - top) / len()).toFixed(4));
      items.forEach((li) => li.classList.toggle('is-on', dotY(li) <= end));
    };
    let queued = false;
    const on = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        update();
      });
    };
    new IntersectionObserver((entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      const act = visible ? addEventListener : removeEventListener;
      act('scroll', on, { passive: true });
      act('resize', on);
      if (visible) on();
    }).observe(road);
    update();
  }

  // 3. Разкриване на секциите: само под сгъвката, само веднъж, само преместване и прозрачност.
  if (!reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.remove('rv-pre');
          e.target.classList.add('rv-in');
          io.unobserve(e.target);
        }),
      { rootMargin: '0px 0px -10% 0px' },
    );
    // Първо всички четения, после записите — иначе всяко добавяне на клас принуждава следващото четене.
    const below = $$('[data-rv]').filter(
      (node) => node.getBoundingClientRect().top > innerHeight * 0.9,
    );
    below.forEach((node) => {
      node.classList.add('rv-pre');
      io.observe(node);
    });
  }
})();
