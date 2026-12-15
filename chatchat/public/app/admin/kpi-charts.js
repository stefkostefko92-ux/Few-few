// Простите графики на KPI: <canvas> (никога SVG), без библиотека и без inline стил. Всяка графика
// има текстова алтернатива: разбивките СА таблица (лентата е украса, aria-hidden), серията има
// таблица под <details>. Рисуването е в kpi-canvas.js; цветовете — токените --chart-* в CSS.

import { t } from '../i18n.js';
import { drawHBar, drawSeries } from './kpi-canvas.js';
import { dataTable, h } from './ui.js';

export const SUPPRESSED = '<5';

/** Числото за рисуване: скритата клетка („<5“) няма стойност. */
const num = (cell) => (typeof cell === 'number' ? cell : 0);

/** Клетка като текст: „<5“ с обяснение за екранния четец и подсказка. */
export function cellNode(cell, fmtNumber) {
  if (cell === SUPPRESSED) {
    return h(
      'span',
      { class: 'kpi-sup', title: t('admin.kpi.suppressed.title', { k: 5 }) },
      SUPPRESSED,
      h('span', { class: 'sr-only' }, ` (${t('admin.kpi.suppressed.title', { k: 5 })})`),
    );
  }
  return fmtNumber(cell);
}

/** Хоризонтална лента 0…100 % (украса до числото в таблицата). */
function bar(value, max, suppressed) {
  const canvas = h('canvas', { class: 'kpi-hbar', 'aria-hidden': 'true' });
  drawHBar(canvas, max > 0 ? value / max : 0, suppressed);
  return canvas;
}

/**
 * Разбивка като таблица с лента: [{label, cell}] + общото (за дяла). Скритите клетки нямат дял.
 */
export function barTable({ caption, items, total, fmtNumber, fmtPct, wide = false }) {
  const max = Math.max(0, ...items.map((i) => num(i.cell)));
  const known = typeof total === 'number' && total > 0;
  const columns = [
    { label: t('admin.kpi.col.label'), render: (i) => i.label },
    { label: t('admin.kpi.col.count'), cls: 'num', render: (i) => cellNode(i.cell, fmtNumber) },
    {
      label: t('admin.kpi.col.share'),
      cls: 'num',
      render: (i) => (known && typeof i.cell === 'number' ? fmtPct(i.cell / total) : '—'),
    },
    {
      label: t('admin.kpi.col.bar'),
      cls: 'kpi-bar-cell',
      render: (i) => bar(num(i.cell), max, i.cell === SUPPRESSED),
    },
  ];
  return h(
    'section',
    { class: wide ? 'kpi-figure kpi-figure-wide' : 'kpi-figure' },
    h('h3', { class: 'kpi-figcap' }, caption),
    dataTable({ columns, rows: items, caption }),
  );
}

/**
 * Серия по кофи (ден/седмица): стълб „създадени“ + вътрешен „от тях решени“. Скритите кофи са
 * пунктирани (горна граница 4). Оста и датите са HTML под графиката.
 */
export function seriesChart({ caption, series, fmtDate, fmtNumber }) {
  const top = Math.max(
    5,
    ...series.map((b) => num(b.created)),
    ...series.map((b) => (b.created === SUPPRESSED ? 4 : 0)),
  );
  const canvas = h('canvas', { class: 'kpi-series', role: 'img', 'aria-label': caption });
  drawSeries(canvas, series, top, (cell) => cell === SUPPRESSED);
  const first = series[0];
  const last = series.at(-1);
  const table = dataTable({
    caption,
    rows: series,
    columns: [
      { label: t('admin.kpi.series.bucket'), render: (b) => fmtDate(b.bucket) },
      {
        label: t('admin.kpi.series.created'),
        cls: 'num',
        render: (b) => cellNode(b.created, fmtNumber),
      },
      {
        label: t('admin.kpi.series.resolved'),
        cls: 'num',
        render: (b) => cellNode(b.resolved, fmtNumber),
      },
      {
        label: t('admin.kpi.series.escalated'),
        cls: 'num',
        render: (b) => cellNode(b.escalated, fmtNumber),
      },
    ],
  });
  return h(
    'section',
    { class: 'kpi-figure kpi-figure-wide' },
    h('h3', { class: 'kpi-figcap' }, caption),
    h(
      'div',
      { class: 'kpi-series-wrap' },
      h('span', { class: 'kpi-ymax muted small', 'aria-hidden': 'true' }, fmtNumber(top)),
      canvas,
    ),
    h(
      'div',
      { class: 'kpi-xaxis muted small', 'aria-hidden': 'true' },
      h('span', {}, first ? fmtDate(first.bucket) : ''),
      h('span', {}, last ? fmtDate(last.bucket) : ''),
    ),
    h(
      'ul',
      { class: 'kpi-legend small' },
      h(
        'li',
        {},
        h('span', { class: 'kpi-key kpi-key-1', 'aria-hidden': 'true' }),
        t('admin.kpi.series.created'),
      ),
      h(
        'li',
        {},
        h('span', { class: 'kpi-key kpi-key-2', 'aria-hidden': 'true' }),
        t('admin.kpi.series.resolved'),
      ),
      h(
        'li',
        {},
        h('span', { class: 'kpi-key kpi-key-sup', 'aria-hidden': 'true' }),
        t('admin.kpi.suppressed.title', { k: 5 }),
      ),
    ),
    h('details', { class: 'kpi-table-alt' }, h('summary', {}, t('admin.kpi.showTable')), table),
  );
}
