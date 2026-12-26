// Търсене по име в прибраните групи на мастър менюто (views/admin/_nav.ejs). Без скрипта полето е скрито,
// а групите се разтварят с мишка и клавиатура.
(() => {
  'use strict';
  const field = document.querySelector('[data-admin-find]');
  if (!field) return;
  const input = field.querySelector('input');
  const none = document.querySelector('[data-admin-none]');
  const folds = [...document.querySelectorAll('.an-fold')].map((el) => ({ el, wasOpen: el.open }));
  field.hidden = false;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLocaleLowerCase('bg');
    let hits = 0;
    for (const { el, wasOpen } of folds) {
      let shown = 0;
      for (const li of el.querySelectorAll('li')) {
        const match = !q || li.querySelector('a').textContent.toLocaleLowerCase('bg').includes(q);
        li.hidden = !match;
        if (match) shown += 1;
      }
      el.hidden = shown === 0;
      el.open = q ? shown > 0 : wasOpen;
      hits += shown;
    }
    none.hidden = hits > 0;
  });
})();
