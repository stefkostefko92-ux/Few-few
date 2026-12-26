/*
 * „?“ с обяснение до всяко поле, колона, секция и раздел (src/http/tips.ts). Един общ прозорец в най-горния
 * слой (Popover API) — не се реже от таблици и панели.
 *
 *   мишка     — отваря се при посочване, стои, докато показалецът е върху „?“ или върху самото обяснение
 *   докосване — отваря и затваря
 *   клавиши   — F1 в поле или върху връзка от менюто показва обяснението ѝ; Tab стига до „?“ на секциите и
 *               колоните (в една таблица — един спирач, стрелките минават по колоните); Escape затваря
 *
 * „?“ до поле не е спирач за Tab: иначе всяко поле би искало две натискания. Без този файл обяснението е в `title`.
 */
(() => {
  'use strict';
  const tips = Array.from(document.querySelectorAll('.tip[data-tip]'));
  if (tips.length === 0) return;

  const pop = document.createElement('div');
  pop.id = 'tip-pop';
  pop.className = 'tip-pop';
  pop.setAttribute('role', 'tooltip');
  const layered = typeof pop.showPopover === 'function';
  if (layered) pop.setAttribute('popover', 'manual');
  else pop.hidden = true;
  document.body.append(pop);

  let current = null;
  let pinned = false;
  let timer = 0;

  const hide = () => {
    clearTimeout(timer);
    if (!current) return;
    current.removeAttribute('aria-describedby');
    current.classList.remove('is-open');
    current = null;
    pinned = false;
    if (layered) pop.hidePopover();
    else pop.hidden = true;
  };

  const place = (tip) => {
    const gap = 8;
    const at = tip.getBoundingClientRect();
    const box = pop.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const below = at.bottom + gap + box.height <= innerHeight;
    const top = below ? at.bottom + gap : Math.max(gap, at.top - gap - box.height);
    const left = Math.min(
      Math.max(gap, at.left + at.width / 2 - box.width / 2),
      width - box.width - gap,
    );
    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(Math.max(gap, left))}px`;
  };

  const show = (tip, pin) => {
    clearTimeout(timer);
    if (current !== tip) {
      hide();
      current = tip;
      pop.textContent = tip.dataset.tip;
      tip.setAttribute('aria-describedby', pop.id);
      tip.classList.add('is-open');
      if (layered) pop.showPopover();
      else pop.hidden = false;
      place(tip);
    }
    pinned = pinned || pin;
  };

  const later = (action, delay) => {
    clearTimeout(timer);
    timer = setTimeout(action, delay);
  };
  const leave = () => {
    if (!pinned) later(hide, 180);
  };

  /** Полето или връзката, до която е „?“ — за F1 и за спирача на Tab. */
  const scopeOf = (tip) => tip.closest('.tf, .nav-i, li');

  /** Обяснението на елемента с фокус: своето, на колоната (поле в ред на таблица) или на обвивката му. */
  const tipFor = (element) => {
    if (!element) return null;
    if (element.matches('.tip')) return element;
    const cell = element.closest('td');
    const head = cell && cell.closest('table').querySelector('thead tr');
    const column = head && head.children[cell.cellIndex];
    const scope = element.closest('.tf, .nav-i, li');
    return (
      (scope && scope.querySelector('.tip[data-tip]')) ||
      (column && column.querySelector('.tip[data-tip]')) ||
      null
    );
  };

  tips.forEach((tip) => {
    tip.removeAttribute('title');
    const scope = scopeOf(tip);
    if (scope && scope.querySelector('input, select, textarea, a[href]')) tip.tabIndex = -1;
    tip.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') later(() => show(tip, false), 90);
    });
    tip.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') leave();
    });
    tip.addEventListener('focus', () => {
      if (tip.matches(':focus-visible')) show(tip, false);
    });
    tip.addEventListener('blur', hide);
    tip.addEventListener('click', (event) => {
      event.preventDefault();
      if (current === tip && pinned) hide();
      else show(tip, true);
    });
  });
  pop.addEventListener('pointerenter', () => clearTimeout(timer));
  pop.addEventListener('pointerleave', leave);

  // Една таблица — един спирач за Tab; стрелките минават по колоните.
  document.querySelectorAll('thead').forEach((head) => {
    const row = Array.from(head.querySelectorAll('.tip'));
    row.forEach((tip, index) => {
      tip.tabIndex = index === 0 ? 0 : -1;
      tip.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        const next = row[index + step];
        if (!step || !next) return;
        event.preventDefault();
        tip.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
        show(next, false);
      });
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && current) {
      hide();
      return;
    }
    if (event.key !== 'F1' || event.ctrlKey || event.altKey || event.metaKey) return;
    const tip = tipFor(document.activeElement);
    if (!tip) return;
    event.preventDefault();
    if (current === tip) hide();
    else show(tip, true);
  });
  document.addEventListener('pointerdown', (event) => {
    if (current && !pop.contains(event.target) && !event.target.closest('.tip')) hide();
  });
  addEventListener('scroll', hide, { passive: true, capture: true });
  addEventListener('resize', hide);
})();
