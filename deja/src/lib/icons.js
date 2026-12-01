// Малки линейни икони — растерни маски (PNG 96×96, бяло на прозрачно) в icons/ui/, оцветени с
// currentColor през CSS mask (.icon в glass.css). Без SVG — правилото на собственика (04.11.2026);
// без emoji и без шрифт с икони. Нова икона: PNG със същите пропорции (линия ~7 px на 96).
const NAMES = new Set(['bookmark', 'sparkle', 'check', 'star', 'chat', 'close', 'folder']);

export function icon(name, className = 'icon') {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  if (NAMES.has(name)) el.style.setProperty('--ico', `url("/icons/ui/${name}.png")`);
  return el;
}
