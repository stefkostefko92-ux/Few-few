// The governor calculation (views/limitatore/calcolo.ejs): the fields typed by hand show only for "Altro
// limitatore" and "Altra fune" (`data-solo`). Without this file every field stays visible; the server reads them
// only for "altro".
(() => {
  'use strict';

  const solo = (select) => {
    document.querySelectorAll(`[data-solo="${select.name}"]`).forEach((el) => {
      el.toggleAttribute('data-off', select.value !== el.dataset.soloValore);
    });
  };

  ['f-limitatore', 'f-fune'].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    select.addEventListener('change', () => solo(select));
  });
})();
