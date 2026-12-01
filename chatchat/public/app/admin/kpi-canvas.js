// Рисуване на KPI графиките върху <canvas> (никога SVG). Цветовете идват от токените в CSS
// (--chart-*), затова следват светлата/тъмната тема; платното се прерисува при смяна на размера
// и на темата. Без inline стил: размерът е от CSS, а буферът се нагласява по devicePixelRatio.

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export const palette = () => ({
  main: css('--chart-1') || '#0a6285',
  grid: css('--chart-grid') || '#cfd7de',
  edge: css('--line-strong') || '#6b7c8b',
  track: css('--surface-2') || '#eef2f5',
});

/** Нагласява буфера на платното към размера му и вика draw(ctx, width, height, palette). */
export function paintCanvas(canvas, draw) {
  const render = () => {
    const w = canvas.clientWidth;
    const hgt = canvas.clientHeight;
    if (!w || !hgt) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(hgt * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, hgt);
    draw(ctx, w, hgt, palette());
  };
  if (typeof ResizeObserver === 'function') new ResizeObserver(render).observe(canvas);
  window.matchMedia?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', render);
  requestAnimationFrame(render);
  return render;
}

/** Хоризонтална лента 0…1 (украса до числото в таблицата). */
export function drawHBar(canvas, ratio, suppressed) {
  paintCanvas(canvas, (ctx, w, hgt, p) => {
    ctx.fillStyle = p.track;
    ctx.fillRect(0, 0, w, hgt);
    if (suppressed) {
      ctx.strokeStyle = p.edge;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(0.5, 0.5, 6, hgt - 1);
      return;
    }
    ctx.fillStyle = p.main;
    ctx.fillRect(0, 0, w * Math.max(0, Math.min(1, ratio)), hgt);
  });
}

/** Стълбове „създадени“ (бледи) с вътрешен „решени“; скритите кофи са пунктирани (горна граница 4). */
export function drawSeries(canvas, series, top, isSup) {
  paintCanvas(canvas, (ctx, w, hgt, p) => {
    const n = Math.max(1, series.length);
    const slot = w / n;
    const gap = Math.min(4, slot * 0.25);
    const y = (v) => hgt - 1 - (v / top) * (hgt - 8);
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75]) {
      const gy = Math.round(y(top * f)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    series.forEach((b, i) => {
      const x = i * slot + gap / 2;
      const bw = Math.max(1, slot - gap);
      if (isSup(b.created)) {
        ctx.strokeStyle = p.edge;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(x + 0.5, y(4) + 0.5, bw - 1, hgt - y(4) - 1);
        ctx.setLineDash([]);
        return;
      }
      if (b.created > 0) {
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = p.main;
        ctx.fillRect(x, y(b.created), bw, hgt - 1 - y(b.created));
        ctx.globalAlpha = 1;
        if (typeof b.resolved === 'number' && b.resolved > 0) {
          const iw = Math.max(1, bw * 0.5);
          ctx.fillRect(x + (bw - iw) / 2, y(b.resolved), iw, hgt - 1 - y(b.resolved));
        }
      }
    });
    ctx.strokeStyle = p.edge;
    ctx.beginPath();
    ctx.moveTo(0, hgt - 0.5);
    ctx.lineTo(w, hgt - 0.5);
    ctx.stroke();
  });
}
