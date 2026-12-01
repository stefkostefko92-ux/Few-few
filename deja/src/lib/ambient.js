// Общ „атмосферен“ слой за всички страници на Déjà: живият фон (nebula),
// бликът на liquid glass, който следва курсора (без SVG филтър — правилото на собственика).
// Прогресивно подобрение: без JS страниците са четими (CSS градиент + стъкло);
// canvas-ът е aria-hidden и не хваща кликове.

import { startNebula } from './nebula.js';

// екранните правоъгълници на (видимите) карти — nebula.surface() протяга нишки към тях
export function cardRects(list, max = 6) {
  return [...list].slice(0, max).map((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight - 24 ? r : null;
  });
}

// елементите от стъкло, по които бликът следва курсора (с псевдоелемент ::before)
const GLASS = '.lg, .result, .card, .page-row, .block, .points li, .pill, .bm, .answer, .nudge';

const TILT = '.result, .page-row';

// бликът на стъклото следва курсора — един делегиран слушател, rAF троттъл
function trackSpecular() {
  let pending = null;
  window.addEventListener(
    'pointermove',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest(GLASS) : null;
      if (!el) return;
      pending = { el, x: e.clientX, y: e.clientY };
      requestAnimationFrame(() => {
        if (!pending) return;
        const r = pending.el.getBoundingClientRect();
        pending.el.style.setProperty('--mx', `${pending.x - r.left}px`);
        pending.el.style.setProperty('--my', `${pending.y - r.top}px`);
        // леко накланяне към курсора — само за резултатите (големите блокове стоят)
        if (pending.el.matches(TILT) && r.width) {
          const nx = (pending.x - r.left) / r.width - 0.5;
          const ny = (pending.y - r.top) / r.height - 0.5;
          pending.el.style.setProperty('--ry', `${(nx * 3.2).toFixed(2)}deg`);
          pending.el.style.setProperty('--rx', `${(-ny * 2.4).toFixed(2)}deg`);
        }
        pending = null;
      });
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest(TILT) : null;
      if (el && !el.contains(e.relatedTarget)) {
        el.style.removeProperty('--rx');
        el.style.removeProperty('--ry');
      }
    },
    { passive: true },
  );
}

export function initAmbient() {
  const canvas = document.createElement('canvas');
  canvas.className = 'nebula';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  trackSpecular();
  document.documentElement.classList.add('lg-ready');

  const nebula = startNebula(canvas);
  // „Жив фон“ (Настройки) — изричен контрол за спиране на движението (WCAG 2.2.2)
  chrome.storage.local
    .get('settings')
    .then(({ settings }) => nebula.setAnimate(settings?.ambientMotion !== false))
    .catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      nebula.setAnimate(changes.settings.newValue?.ambientMotion !== false);
    }
  });
  return nebula;
}
