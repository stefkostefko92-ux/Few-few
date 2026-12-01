// Общ „атмосферен“ слой за всички страници на Déjà: живият фон (nebula),
// бликът на liquid glass, който следва курсора (без SVG филтър — правилото на собственика).
// Прогресивно подобрение: без JS страниците са четими (CSS градиент + стъкло);
// canvas-ът е aria-hidden и не хваща кликове.

import { startNebula } from './nebula.js';

// елементите от стъкло, по които бликът следва курсора (с псевдоелемент ::before)
const GLASS = '.lg, .result, .card, .page-row, .block, .points li, .pill';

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
        pending = null;
      });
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
