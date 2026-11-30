/*
 * „Пътят до 01.07.2028“ на /e-fakturi-2028: времева линия върху <canvas>, в точен мащаб по дни.
 * Гилошна лента (като в героя), запълнена до днес; четири етапа (номерата са на списъка под линията);
 * годишни чертички; „Днес“. Нищо не се движи — чертае се веднъж и при смяна на размера или темата.
 * Платното е украса (aria-hidden): датите и текстът са в списъка под него, затова без този файл страницата е пълна.
 */
(() => {
  'use strict';
  const cv = document.querySelector('canvas[data-line]');
  if (!cv) return;
  const root = document.documentElement;
  const token = (name) => getComputedStyle(root).getPropertyValue(name).trim();
  const day = (iso) => Date.parse(iso + 'T00:00:00Z') / 86400000;
  const D = [cv.dataset.d1, cv.dataset.d2, cv.dataset.d3, cv.dataset.d4].map(day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;

  const draw = () => {
    const rect = cv.getBoundingClientRect();
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(rect.width * d);
    const h = Math.round(rect.height * d);
    if (!w || !h) return;
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const x = cv.getContext('2d');
    x.clearRect(0, 0, w, h);
    const c1 = token('--intaglio');
    const c2 = token('--tq');
    const rule = token('--rule');
    const sheet = token('--sheet');
    const ink2 = token('--ink-2');
    const onInt = token('--on-intaglio');
    const serial = token('--font-serial') || 'sans-serif';
    const sans = token('--font-sans') || 'sans-serif';

    const pad = 26 * d;
    const x0 = pad;
    const x1 = w - pad;
    const px = (v) => x0 + ((Math.min(Math.max(v, D[0]), D[3]) - D[0]) / (D[3] - D[0])) * (x1 - x0);
    const y = h * 0.58;
    const tx = px(today);

    // Годишни чертички и годините.
    x.font = `${12 * d}px ${sans}`;
    x.textBaseline = 'top';
    x.fillStyle = ink2;
    x.strokeStyle = rule;
    x.lineWidth = d;
    [2027, 2028].forEach((yr) => {
      const X = px(Date.UTC(yr, 0, 1) / 86400000);
      x.beginPath();
      x.moveTo(X, y - 14 * d);
      x.lineTo(X, y + 34 * d);
      x.stroke();
      x.textAlign = 'left';
      x.fillText(String(yr), X + 5 * d, y + 20 * d);
    });

    // Лентата: шест синусоиди; светли до днес — цветни.
    const ribbon = (colorFor, clipTo) => {
      x.save();
      x.beginPath();
      x.rect(clipTo[0], 0, clipTo[1] - clipTo[0], h);
      x.clip();
      x.lineWidth = 0.9 * d;
      for (let j = 0; j < 6; j++) {
        x.strokeStyle = colorFor(j);
        x.beginPath();
        const amp = (j % 3 === 2 ? 5 : 8) * d;
        for (let X = x0; X <= x1; X += 1) {
          const Y = y + amp * Math.sin(((X - x0) / (46 * d)) * Math.PI * 2 + (j * Math.PI) / 3);
          if (X > x0) x.lineTo(X, Y);
          else x.moveTo(X, Y);
        }
        x.stroke();
      }
      x.restore();
    };
    ribbon(() => rule, [tx, w]);
    ribbon((j) => (j % 2 ? c2 : c1), [0, tx]);

    // Днес.
    x.strokeStyle = c1;
    x.lineWidth = 1.5 * d;
    x.setLineDash([4 * d, 3 * d]);
    x.beginPath();
    x.moveTo(tx, 22 * d);
    x.lineTo(tx, y + 12 * d);
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = c1;
    x.font = `600 ${13 * d}px ${sans}`;
    x.textAlign = tx > w - 70 * d ? 'right' : 'left';
    x.fillText(cv.dataset.today || '', tx + (x.textAlign === 'left' ? 6 : -6) * d, 4 * d);

    // Етапите: 1 и 3, 4 над линията, 2 под нея (1 и 2 са на седмица един от друг).
    const up = [true, false, true, true];
    D.forEach((v, i) => {
      const X = px(v);
      const big = i === 3;
      const r = (big ? 14 : 11) * d;
      const Y = y + (up[i] ? -30 : 30) * d;
      x.strokeStyle = c1;
      x.lineWidth = 1.5 * d;
      x.beginPath();
      x.moveTo(X, y);
      x.lineTo(X, Y);
      x.stroke();
      x.beginPath();
      x.arc(X, Y, r, 0, Math.PI * 2);
      x.fillStyle = big ? c1 : sheet;
      x.fill();
      x.lineWidth = 2 * d;
      x.stroke();
      x.fillStyle = big ? onInt : c1;
      x.font = `700 ${(big ? 18 : 15) * d}px ${serial}`;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(String(i + 1), X, Y + 0.5 * d);
      x.textBaseline = 'top';
    });
  };

  if ('ResizeObserver' in window) new ResizeObserver(draw).observe(cv);
  else addEventListener('resize', draw);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
  const faces = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
  faces.then(draw, draw);
  draw();
})();
