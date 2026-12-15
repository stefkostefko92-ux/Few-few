import React, { useEffect, useRef } from 'react';
import { canvasRad, polar, WHEEL_R as R, type WheelArc } from '../lib/wheelGeometry';

// Колелото на късмета на <canvas> (правилото „никога SVG“, 04.11). Три слоя с еднакъв размер:
// основа (златен ръб), ротор (резени, знаци, надписи, щифтове — върти се с CSS transform, както
// преди) и горен слой (контур и стрелка). Центърът се натиска през DOM бутон.

interface Seg { id: string }

// Тон по вид награда — злато, опит, отвара, енергия, предмет, джакпот.
export const TONES: Record<string, [string, string]> = {
  gold_stash: ['#b9862c', '#7a5212'],
  heavy_purse: ['#d6a13d', '#8f6418'],
  insight: ['#5a4bb0', '#2e2468'],
  vision: ['#7b58d6', '#3f2a86'],
  potion: ['#b2333a', '#5e1418'],
  vigor: ['#1f8b54', '#0f4a2c'],
  ring: ['#8d99ac', '#3e4757'],
  jackpot: ['#ffe08a', '#c8901f'],
};
export const tone = (id: string): [string, string] => TONES[id] || TONES.gold_stash;

/** Логическият размер на платното: колелото (R+10) и стрелката (до 122 над центъра). */
const HALF = 124;

type Draw = (ctx: CanvasRenderingContext2D, scale: number) => void;

/** Платно с размера на контейнера × devicePixelRatio; (0,0) е центърът на колелото. */
function useLayer(draw: Draw, deps: React.DependencyList): React.RefObject<HTMLCanvasElement> {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const css = canvas.clientWidth;
      if (!css) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const px = Math.round(css * dpr);
      if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const scale = px / (HALF * 2);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, px, px);
      ctx.setTransform(scale, 0, 0, scale, px / 2, px / 2);
      draw(ctx, scale);
    };
    paint();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(paint) : null;
    ro?.observe(canvas);
    return () => ro?.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

const GLYPH = { stroke: '#fff7df', width: 1.6 };

/** Малки знаци вместо емоджи — четат се еднакво на всяка платформа. */
function drawGlyph(ctx: CanvasRenderingContext2D, kind: string): void {
  ctx.lineWidth = GLYPH.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = kind === 'jackpot' ? '#3a2708' : GLYPH.stroke;
  const path = (d: string) => ctx.stroke(new Path2D(d));
  const circle = (cx: number, cy: number, r: number) => { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); };
  switch (kind) {
    case 'insight':
    case 'vision':
      return path('M0 -6 L1.8 -1.8 L6 0 L1.8 1.8 L0 6 L-1.8 1.8 L-6 0 L-1.8 -1.8 Z');
    case 'potion':
      return path('M-2 -6 H2 M-1.5 -6 V-2.5 L-5 3.5 Q-5.5 6 -3 6 H3 Q5.5 6 5 3.5 L1.5 -2.5 V-6');
    case 'vigor':
      return path('M1.5 -6.5 L-3.5 0.5 H0.5 L-1.5 6.5 L3.5 -0.5 H-0.5 Z');
    case 'ring':
      circle(0, 1.5, 4.2);
      return path('M-2 -3.6 L0 -6.5 L2 -3.6');
    case 'jackpot':
      return path('M-6 4 L-6 -3 L-3 0 L0 -5 L3 0 L6 -3 L6 4 Z');
    default:
      circle(0, 0, 5.2);
      return circle(0, 0, 2.6);
  }
}

function bodyFont(): string {
  if (typeof document === 'undefined') return 'sans-serif';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim();
  return v || 'Inter, system-ui, sans-serif';
}

export interface WheelDiscProps<S extends Seg> {
  arcs: WheelArc<S>[];
  /** Кратък надпис на резен (само широките резени ≥ 26° го показват). */
  label: (seg: S) => string;
  rotation: number;
  spinMs: number;
  ready: boolean;
  hubLabel: string;
  ariaLabel: string;
  onHub: () => void;
}

export default function WheelDisc<S extends Seg>({ arcs, label, rotation, spinMs, ready, hubLabel, ariaLabel, onHub }: WheelDiscProps<S>): React.ReactElement {
  const labels = arcs.map((a) => label(a.seg)).join('\u0001');

  const base = useLayer((ctx) => {
    const rim = ctx.createLinearGradient(0, -(R + 10), 0, R + 10);
    rim.addColorStop(0, '#f6dc93');
    rim.addColorStop(0.5, '#b4842c');
    rim.addColorStop(1, '#6f4c12');
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.arc(0, 0, R + 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b0a0d';
    ctx.beginPath(); ctx.arc(0, 0, R + 4, 0, Math.PI * 2); ctx.fill();
  }, []);

  const rotor = useLayer((ctx) => {
    const font = bodyFont();
    for (const { seg, a0, a1, mid } of arcs) {
      const [light, dark] = tone(seg.id);
      const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      fill.addColorStop(0.18, dark);
      fill.addColorStop(1, light);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, R, canvasRad(a0), canvasRad(a1));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.55)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      const [ix, iy] = polar(R * 0.85, mid);
      ctx.save();
      ctx.translate(ix, iy);
      ctx.rotate((mid * Math.PI) / 180);
      drawGlyph(ctx, seg.id);
      ctx.restore();

      if (a1 - a0 >= 26) {
        // Надписът лежи по радиуса; на лявата половина се обръща, за да не е с главата надолу.
        const flip = mid > 180;
        ctx.save();
        ctx.rotate((mid * Math.PI) / 180);
        ctx.translate(0, -R * 0.52);
        ctx.rotate(((flip ? 90 : -90) * Math.PI) / 180);
        ctx.font = `600 7px ${font}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0.14px';
        const text = label(seg).toLocaleUpperCase();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0,0,0,.55)';
        ctx.lineWidth = 1.6;
        ctx.strokeText(text, 0, 0);
        ctx.fillStyle = '#fff7df';
        ctx.fillText(text, 0, 0);
        ctx.restore();
      }
    }
    for (const { a0 } of arcs) {
      const [x, y] = polar(R + 0.5, a0);
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = '#f3d27d';
      ctx.fill();
      ctx.strokeStyle = '#5a3d0c';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
  }, [arcs, labels]);

  const top = useLayer((ctx, scale) => {
    ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const pointer = new Path2D('M0 -96 L-9 -122 L9 -122 Z');
    ctx.save();
    // сянката не се мащабира с transform — в пиксели на платното
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowOffsetY = 3 * scale;
    ctx.shadowBlur = 3 * scale;
    ctx.fillStyle = '#f6dc93';
    ctx.fill(pointer);
    ctx.restore();
    ctx.strokeStyle = '#5a3d0c';
    ctx.lineWidth = 1.4;
    ctx.lineJoin = 'miter';
    ctx.stroke(pointer);
  }, []);

  return (
    <div className="wheel-disc" role="img" aria-label={ariaLabel}>
      <canvas ref={base} className="wheel-layer" aria-hidden />
      <canvas
        ref={rotor}
        className="wheel-layer wheel-rotor"
        style={{ transform: `rotate(${rotation}deg)`, transitionDuration: `${spinMs}ms` }}
        aria-hidden
      />
      <canvas ref={top} className="wheel-layer" aria-hidden />
      <button type="button" tabIndex={-1} aria-hidden className={`wheel-hub${ready ? ' ready' : ''}`} onClick={onHub}>
        <span>{hubLabel}</span>
      </button>
    </div>
  );
}
