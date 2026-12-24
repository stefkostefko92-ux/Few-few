import type { DragEvent } from 'react';

/** Превъртането на плана по часове (SPEC инв. 85): размерите на клетките и автоматичното превъртане при влачене. */

/** Едри цели за влаченето (SPEC инв. 85): час поне 80 px, ред поне 72 px. */
export const HOUR_PX = 80;
export const LANE_PX = 64;
/** Близо до ръба на часовете лентата се превърта сама, докато нещо се влачи. */
const EDGE_PX = 64;
const STEP_PX = 32;

/** Ширината на закрепените колони (имената, на широк екран и „Senza ora“). */
function pinnedWidth(scroller: HTMLElement): number {
  return [...scroller.querySelectorAll<HTMLElement>('[data-pin]')]
    .filter((x) => getComputedStyle(x).position === 'sticky')
    .reduce((sum, x) => sum + x.offsetWidth, 0);
}

/** Превърта така, че часът `hour` да е първият видим вдясно от закрепените колони. */
export function scrollToHour(scroller: HTMLElement, hour: number): void {
  const content = scroller.firstElementChild;
  const cell = scroller.querySelector<HTMLElement>(`[data-hour="${hour}"]`);
  if (!content || !cell) return;
  const x = cell.getBoundingClientRect().left - content.getBoundingClientRect().left;
  scroller.scrollLeft = Math.max(0, x - pinnedWidth(scroller));
}

/** Показалецът до левия или десния ръб на видимите часове превърта лентата натам. */
export function edgeScroll(scroller: HTMLElement, clientX: number): void {
  const box = scroller.getBoundingClientRect();
  if (box.width === 0 || !Number.isFinite(clientX)) return;
  const left = box.left + pinnedWidth(scroller);
  if (clientX <= box.right && clientX > box.right - EDGE_PX) scroller.scrollLeft += STEP_PX;
  else if (clientX >= left && clientX < left + EDGE_PX) scroller.scrollLeft -= STEP_PX;
}

/** Часът под показалеца в лентата на шофьора (0–23); без координати — null (не се гадае). */
export function hourAt(e: DragEvent<HTMLElement>): number | null {
  if (!Number.isFinite(e.clientX)) return null;
  const left = e.currentTarget.getBoundingClientRect().left;
  return Math.min(23, Math.max(0, Math.floor((e.clientX - left) / HOUR_PX)));
}
