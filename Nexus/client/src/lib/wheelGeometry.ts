// Геометрията на колелото на късмета — чиста, без DOM, за да се тества
// (server/src/game/__tests__/wheelGeometry.test.ts). Рисуването е на <canvas> в pages/Wheel.tsx
// (правилото „никога SVG“, 04.11). Ъглите са в градуси от 12 часа по часовниковата стрелка.

export const WHEEL_R = 100; // радиус на колелото в логически единици (платното се мащабира)

// Ред на рисуване: съседните резени сменят цвета (злато ↔ опит ↔ отвара…); джакпотът стои между
// тъмни резени, за да се вижда. Непознати id-та отиват накрая.
export const DRAW_ORDER = ['gold_stash', 'insight', 'heavy_purse', 'potion', 'vision', 'jackpot', 'vigor', 'ring'];

export interface WheelArc<S> { seg: S; a0: number; a1: number; mid: number }

/** Точка по окръжността; 0° е 12 часа, ъгълът расте по часовника. */
export function polar(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
}

/** Ъгъл за CanvasRenderingContext2D.arc() (радиани от 3 часа) от ъгъл „от 12 часа“. */
export function canvasRad(deg: number): number {
  return ((deg - 90) * Math.PI) / 180;
}

/** Резените следват реалните шансове от сървъра; най-малкият е поне ~4°, за да се вижда. */
export function wheelArcs<S extends { id: string; chance: number }>(segments: readonly S[]): WheelArc<S>[] {
  if (!segments.length) return [];
  const rank = (id: string) => {
    const i = DRAW_ORDER.indexOf(id);
    return i < 0 ? DRAW_ORDER.length : i;
  };
  const ordered = [...segments].sort((a, b) => rank(a.id) - rank(b.id));
  const raw = ordered.map((s) => Math.max(4, s.chance * 360));
  const k = 360 / raw.reduce((a, b) => a + b, 0);
  let at = 0;
  return ordered.map((s, i) => {
    const a0 = at;
    at = i === ordered.length - 1 ? 360 : at + raw[i] * k;
    return { seg: s, a0, a1: at, mid: (a0 + at) / 2 };
  });
}

/**
 * Новият ъгъл на ротора: напред с `turns` пълни оборота, така че точката `targetDeg` от колелото
 * да застане под стрелката (12 часа).
 */
export function landingRotation(current: number, targetDeg: number, turns: number): number {
  const base = current - (((current % 360) + 360) % 360);
  let next = base + 360 * turns + (360 - (((targetDeg % 360) + 360) % 360));
  while (next <= current) next += 360;
  return next;
}
