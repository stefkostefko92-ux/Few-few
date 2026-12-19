// The machine calculation form (views/argano/calcolo.ejs).
// - The card under the rope choice shows the data of the rope chosen from the tables (each option carries
//   them as data-*).
// - A block marked `data-solo="<select>" data-solo-valore="<value>"` shows only while that select has that
//   value: the fields typed by hand for "Altra fune" and "Altra misura", the wrap angle quotes for the
//   machine room on top.
// - The fields of the new machine follow what is surveyed on the existing one (D1, ratio, motor speed,
//   drive, D2) while nobody has written in them: empty, or still holding what this page copied there.
// Without this file every block stays visible, nothing follows and the card shows the rope of the page as
// it came from the server.
(() => {
  'use strict';

  const form = document.querySelector('form.form');
  if (!form) return;

  const solo = (select) => {
    document.querySelectorAll('[data-solo]').forEach((el) => {
      if (el.dataset.solo === select.name)
        el.toggleAttribute('data-off', select.value !== el.dataset.soloValore);
    });
  };

  const nomiSolo = new Set(
    Array.from(document.querySelectorAll('[data-solo]'), (el) => el.dataset.solo),
  );
  nomiSolo.forEach((nome) => {
    const select = form.elements.namedItem(nome);
    if (select instanceof HTMLSelectElement) select.addEventListener('change', () => solo(select));
  });

  const fune = document.getElementById('f-fune');
  const scheda = document.querySelector('[data-scheda-fune]');
  if (fune instanceof HTMLSelectElement && scheda) {
    fune.addEventListener('change', () => {
      const option = fune.selectedOptions[0];
      const dati = option && option.dataset.formazione ? option.dataset : null;
      scheda.hidden = !dati;
      if (!dati) return;
      scheda.querySelectorAll('[data-dato]').forEach((dd) => {
        dd.textContent = dati[dd.dataset.dato] || '';
      });
    });
  }

  // Surveyed field → field of the new machine. The new one follows while it is empty or still holds the
  // value copied there; once someone writes in it, it stays theirs.
  const SEGUE = [
    ['diametroPuleggiaRilevato', 'diametroPuleggia'],
    ['rapportoRilevatoA', 'rapportoA'],
    ['rapportoRilevatoB', 'rapportoB'],
    ['giriRilevati', 'giriMotore'],
    ['motoreRilevato', 'azionamento'],
    ['diametroRinvio', 'avvolgimentoD2'],
  ];
  const copiato = new WeakMap();
  const valore = (el) => el.value.trim();
  const segue = (dest) =>
    !dest.readOnly && !dest.disabled && (valore(dest) === '' || copiato.get(dest) === dest.value);
  const puoAvere = (dest, v) =>
    !(dest instanceof HTMLSelectElement) || Array.from(dest.options).some((o) => o.value === v);

  for (const [da, a] of SEGUE) {
    const sorgente = form.elements.namedItem(da);
    const dest = form.elements.namedItem(a);
    if (!(sorgente instanceof HTMLElement) || !(dest instanceof HTMLElement)) continue;
    // The ratio numerator is a select that always has a value: it follows only together with the
    // denominator, i.e. while the new ratio is still the copied one or empty.
    const segueAncheSe = a === 'rapportoA' ? form.elements.namedItem('rapportoB') : null;
    // What the server proposed in an empty form and equals the surveyed value counts as copied.
    if (valore(dest) !== '' && dest.value === sorgente.value) copiato.set(dest, dest.value);
    const aggiorna = () => {
      if (segueAncheSe instanceof HTMLInputElement && !segue(segueAncheSe)) return;
      if (a !== 'rapportoA' && !segue(dest)) return;
      if (!puoAvere(dest, sorgente.value) || dest.value === sorgente.value) return;
      dest.value = sorgente.value;
      copiato.set(dest, dest.value);
      dest.dispatchEvent(
        new Event(dest instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
      );
    };
    sorgente.addEventListener(sorgente instanceof HTMLSelectElement ? 'change' : 'input', aggiorna);
  }
})();
