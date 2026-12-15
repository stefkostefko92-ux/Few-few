import type { CSSProperties } from "react";
import { TABLE } from "@aso/shared";

/**
 * 2D масата се рисува с DOM/CSS (без SVG): всеки кръг е абсолютно позициониран
 * елемент в проценти от кутията, а дебелините — в `cqw` на контейнера
 * (`container-type: inline-size`), за да се мащабират с масата.
 */
export interface FeltBox {
  /** Горният ляв ъгъл на кутията в единици на масата. */
  x0: number;
  y0: number;
  /** Размерът на кутията в единици на масата. */
  w: number;
  h: number;
}

/** Самото сукно: 0..TABLE.w × 0..TABLE.h. */
export const FELT: FeltBox = { x0: 0, y0: 0, w: TABLE.w, h: TABLE.h };

const pct = (v: number) => `${v * 100}%`;

/** Кръг с център (x, y) и радиус r (единици на масата) като left/top/width/height. */
export function disc(box: FeltBox, x: number, y: number, r: number): CSSProperties {
  return {
    left: pct((x - r - box.x0) / box.w),
    top: pct((y - r - box.y0) / box.h),
    width: pct((2 * r) / box.w),
    height: pct((2 * r) / box.h),
  };
}

/** Точка в проценти от кутията. */
export function at(box: FeltBox, x: number, y: number): { left: string; top: string } {
  return { left: pct((x - box.x0) / box.w), top: pct((y - box.y0) / box.h) };
}

/** Дължина в единици на масата → `cqw` (ширината на контейнера = box.w единици). */
export function cqw(box: FeltBox, units: number): string {
  return `${(units / box.w) * 100}cqw`;
}

/** Сукното: радиалният градиент на досегашния рендер (40% 35%, радиус 80%). */
export function clothBackground(cloth: { a: string; b: string }): string {
  return `radial-gradient(80% 80% at 40% 35%, ${cloth.a} 0%, ${cloth.b} 100%)`;
}

/** Топка на ивици: бяла с цветна лента ±0.42r през средата (като GL текстурата). */
export function stripeBackground(color: string): string {
  return `linear-gradient(180deg, #f4f1e8 29%, ${color} 29%, ${color} 71%, #f4f1e8 71%)`;
}
