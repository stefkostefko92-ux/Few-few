// A text cut to the room of an order-module field (the owner, 16 December 2026 — "tipo di argano: perché a volte non
// escono tutte le lettere e i numeri"): the supplier's form has room for N characters (MoviLift "Argano": 11), so the
// text that follows the scheda or another module is cut to it, as the server cuts it. Under the field the page says so,
// with the whole text, so the person can write a shorter version there; the scheda keeps the whole text and the
// supplier's PDF is not changed. moduli.js and collegati-luoghi.js call window.rilieviTaglio(field, wholeText) each time
// they write a text into a following field; who types in the field takes it over and the note goes.
(() => {
  'use strict';

  const form = document.querySelector('form[data-scheda-form]');
  const modello = form ? form.dataset.msgTaglio || '' : '';
  if (!form || !modello) return;

  const idDi = (el) => `taglio-${el.id || el.name}`;

  const togli = (el) => {
    const nota = document.getElementById(idDi(el));
    if (!nota) return;
    nota.remove();
    const resto = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== nota.id);
    if (resto.length) el.setAttribute('aria-describedby', resto.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const segna = (el, testo) => {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
    const max = el.maxLength;
    if (!(max > 0) || typeof testo !== 'string' || testo.length <= max) {
      togli(el);
      return;
    }
    const id = idDi(el);
    let nota = document.getElementById(id);
    if (!nota) {
      nota = document.createElement('p');
      nota.id = id;
      nota.className = 'field__hint field__hint--taglio';
      nota.dataset.taglio = el.name;
      el.insertAdjacentElement('afterend', nota);
      const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
      el.setAttribute('aria-describedby', [...ids, id].join(' '));
    }
    nota.textContent = modello.replace('{n}', String(max)).replace('{testo}', testo);
  };

  window.rilieviTaglio = segna;

  // Who types in the field takes it over: the note goes (the page's own events are not typing).
  form.addEventListener('input', (event) => {
    const el = event.target;
    if (event.isTrusted && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement))
      togli(el);
  });
})();
