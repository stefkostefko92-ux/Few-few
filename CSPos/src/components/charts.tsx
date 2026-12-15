"use client";

// Колонна графика без зависимости, на <canvas> (никога SVG — правилото на собственика, 04.11.2026).
// Една серия: заглавието казва какво е нарисувано, затова няма легенда. Правилата (dataviz): стълб
// ≤ 24 px със заоблен връх и прав при основата, тънка мрежа, етикет само на най-високия стълб,
// подсказка при посочване/фокус (стрелки от клавиатурата), таблица като достъпна алтернатива.
// Цветът #c47d0a е златото на марката, затъмнено до ≥ 3:1 върху фона (валидирано) — чистото
// #f5a623 е 1,97:1 и не се вижда като данни. Геометрията е в @/lib/charts-geometry (тествана).

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ChartBar, Table } from "@phosphor-icons/react";
import { columnAt, columnGeometry, type ColumnDatum } from "@/lib/charts-geometry";

export type { ColumnDatum } from "@/lib/charts-geometry";

const MARK = "#c47d0a";
const GRID = "#e3e8f0";
const BASE = "#c5cedb";
const AXIS_TEXT = "#8391a9"; // ink-500
const PEAK_TEXT = "#33405c"; // ink-200

function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Стълб със заоблен връх и прав при основата. */
function columnPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, base: number) {
  const h = base - y;
  if (h <= 0) return;
  const r = Math.min(4, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, base);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, base);
  ctx.closePath();
  ctx.fill();
}

export function ColumnChart({
  title,
  description,
  data,
  formatValue,
  formatAxis,
  height = 220,
  emptyText = "Няма данни за периода.",
}: {
  title: string;
  description?: string;
  data: ColumnDatum[];
  formatValue: (v: number) => string;
  formatAxis: (v: number) => string;
  height?: number;
  emptyText?: string;
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>(640);
  const [active, setActive] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const [grow, setGrow] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setGrow(1);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      setGrow(1 - (1 - t) ** 3); // ease-out
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const geo = useMemo(() => columnGeometry(data, width, height, formatAxis), [data, width, height, formatAxis]);

  // Рисуване на <canvas>: мрежа и ос, стълбовете (растат от основата), етикет на най-високия и
  // кратките етикети отдолу. Остро при devicePixelRatio; пречертава се при всяка промяна.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const font = getComputedStyle(canvas).fontFamily || "system-ui, sans-serif";

    ctx.font = `11px ${font}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    for (const t of geo.ticks) {
      const y = Math.round(geo.y(t)) + 0.5;
      ctx.strokeStyle = t === 0 ? BASE : GRID;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(geo.m.left, y);
      ctx.lineTo(geo.m.left + geo.innerW, y);
      ctx.stroke();
      ctx.fillStyle = AXIS_TEXT;
      ctx.fillText(formatAxis(t), geo.m.left - 8, y);
    }

    data.forEach((d, i) => {
      const x = geo.m.left + geo.band * i + (geo.band - geo.barW) / 2;
      const top = geo.base - (geo.base - geo.y(d.value)) * grow;
      ctx.globalAlpha = active === null || active === i ? 1 : 0.38;
      ctx.fillStyle = MARK;
      columnPath(ctx, x, top, geo.barW, geo.base);
    });
    ctx.globalAlpha = 1;

    const peak = data[geo.peak];
    if (geo.max > 0 && peak && active === null && grow >= 1) {
      ctx.font = `600 11px ${font}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = PEAK_TEXT;
      ctx.fillText(formatValue(peak.value), geo.m.left + geo.band * geo.peak + geo.band / 2, geo.y(peak.value) - 7);
    }

    ctx.font = `11px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = AXIS_TEXT;
    data.forEach((d, i) => {
      if (i % geo.every === 0) ctx.fillText(d.short, geo.m.left + geo.band * i + geo.band / 2, geo.base + 18);
    });
  }, [data, geo, width, height, grow, active, formatAxis, formatValue]);

  const peakDatum = data[geo.peak];
  const summary =
    geo.max > 0 && peakDatum
      ? `${title}: най-високо ${peakDatum.label} — ${formatValue(peakDatum.value)}.`
      : `${title}: ${emptyText}`;

  const tip = active !== null ? data[active] : null;
  const tipX = active !== null ? geo.m.left + geo.band * active + geo.band / 2 : 0;
  const tipY = tip ? geo.y(tip.value) : 0;

  return (
    <section className="card p-5" aria-labelledby={titleId}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 id={titleId} className="font-bold">
            {title}
          </h2>
          {description && <p className="text-xs text-ink-400 mt-0.5">{description}</p>}
        </div>
        <button
          type="button"
          className="chip !py-1 !px-2.5 text-xs"
          onClick={() => setAsTable((v) => !v)}
          aria-pressed={asTable}
          title={asTable ? "Покажи графиката" : "Покажи като таблица"}
        >
          {asTable ? <ChartBar size={14} /> : <Table size={14} />}
          {asTable ? "Графика" : "Таблица"}
        </button>
      </div>

      {asTable ? (
        <div className="max-h-[260px] overflow-y-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Период</th>
                <th className="text-right">Стойност</th>
                {data.some((d) => d.detail) && <th className="text-right">Подробности</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.key}>
                  <td>{d.label}</td>
                  <td className="text-right tabular-nums font-semibold">{formatValue(d.value)}</td>
                  {data.some((x) => x.detail) && <td className="text-right text-ink-400">{d.detail ?? ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrapRef} className="relative">
          {geo.max === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-400 pointer-events-none">
              {emptyText}
            </div>
          )}
          <canvas
            ref={canvasRef}
            style={{ width, height }}
            role="img"
            aria-label={summary}
            tabIndex={0}
            className="block outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25 rounded-xl touch-pan-y"
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") setActive((a) => Math.min(data.length - 1, (a ?? -1) + 1));
              else if (e.key === "ArrowLeft") setActive((a) => Math.max(0, (a ?? data.length) - 1));
              else if (e.key === "Escape") setActive(null);
            }}
            onBlur={() => setActive(null)}
            onPointerLeave={() => setActive(null)}
            onPointerMove={(e) => setActive(columnAt(e.clientX - e.currentTarget.getBoundingClientRect().left, geo, data.length))}
            onPointerDown={(e) => setActive(columnAt(e.clientX - e.currentTarget.getBoundingClientRect().left, geo, data.length))}
          >
            {summary}
          </canvas>

          {tip && (
            <div
              role="status"
              className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-xl bg-white/95 px-3 py-2 text-xs shadow-pop backdrop-blur-xl border border-black/[0.06] whitespace-nowrap"
              style={{ left: Math.min(Math.max(tipX, 70), width - 70), top: Math.max(tipY - 10, 46) }}
            >
              <div className="font-bold text-sm text-ink-100 tabular-nums">{formatValue(tip.value)}</div>
              <div className="text-ink-400">{tip.label}</div>
              {tip.detail && <div className="text-ink-400">{tip.detail}</div>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Евро за оста: „0 €“, „50 €“, „1,2 хил. €“ — кратко, един стил на ос. */
export function euroAxis(cents: number): string {
  const eur = cents / 100;
  if (eur >= 1000) return `${(eur / 1000).toLocaleString("bg-BG", { maximumFractionDigits: 1 })} хил. €`;
  return `${eur.toLocaleString("bg-BG", { maximumFractionDigits: eur < 10 && eur % 1 !== 0 ? 2 : 0 })} €`;
}
