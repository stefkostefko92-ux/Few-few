// Геометрията на колонната графика — чиста функция (без DOM), едно място за мащаба, стълбовете и
// зоните за посочване. components/charts.tsx само рисува на <canvas> по нея (никога SVG).

export interface ColumnDatum {
  key: string;
  /** Пълният етикет — в подсказката и таблицата. */
  label: string;
  /** Кратък етикет под стълба. */
  short: string;
  value: number;
  /** Допълнителен ред в подсказката (напр. брой бонове). */
  detail?: string;
}

export function niceStep(max: number, ticks: number): number {
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

export interface ColumnGeometry {
  m: { top: number; right: number; bottom: number; left: number };
  innerW: number;
  innerH: number;
  band: number;
  barW: number;
  y: (v: number) => number;
  ticks: number[];
  /** Етикет под всеки n-ти стълб (за да не се застъпват). */
  every: number;
  peak: number;
  max: number;
  base: number;
}

export function columnGeometry(
  data: Pick<ColumnDatum, "value">[],
  width: number,
  height: number,
  formatAxis: (v: number) => string
): ColumnGeometry {
  const max = Math.max(0, ...data.map((d) => d.value));
  const step = max > 0 ? niceStep(max, 4) : 1;
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const left = Math.max(...ticks.map((t) => formatAxis(t).length)) * 6.6 + 14;
  const m = { top: 24, right: 8, bottom: 28, left };
  const innerW = Math.max(40, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const band = innerW / Math.max(1, data.length);
  const barW = Math.max(2, Math.min(24, band * 0.62));
  const y = (v: number) => m.top + innerH - (v / top) * innerH;
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(innerW / 46))));
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);
  return { m, innerW, innerH, band, barW, y, ticks, every, peak, max, base: m.top + innerH };
}

/** Индексът на стълба под x (цялата лента е зона за посочване — по-голяма от стълба). */
export function columnAt(x: number, g: ColumnGeometry, count: number): number | null {
  if (count <= 0 || x < g.m.left || x >= g.m.left + g.innerW) return null;
  return Math.min(count - 1, Math.floor((x - g.m.left) / g.band));
}
