/*
 * Търсене в „Как работи“ и „Какво ново“: скрива записите без търсения текст и празните групи.
 * Без този файл полето не се показва и всичко се чете както досега.
 */
(() => {
  'use strict';
  const box = document.querySelector('[data-filter]');
  if (!box) return;
  const input = box.querySelector('input');
  const count = box.querySelector('[data-filter-status]');
  const items = Array.from(document.querySelectorAll('[data-filter-item]'));
  const groups = Array.from(document.querySelectorAll('[data-filter-group]'));
  const lower = (text) => text.toLocaleLowerCase(document.documentElement.lang);
  const texts = items.map((item) => lower(item.textContent));
  box.hidden = false;
  input.addEventListener('input', () => {
    const words = lower(input.value).split(/\s+/).filter(Boolean);
    let found = 0;
    items.forEach((item, index) => {
      const match = words.every((word) => texts[index].includes(word));
      item.hidden = !match;
      if (match) found += 1;
    });
    groups.forEach((group) => {
      group.hidden = !group.querySelector('[data-filter-item]:not([hidden])');
    });
    count.textContent = words.length === 0 ? '' : count.dataset.found.replace('{n}', found);
  });
})();
