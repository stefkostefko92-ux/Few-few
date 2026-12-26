// "Only capital letters" on a scheda (the owner, 16 December 2026; src/schede/maiuscole.ts): while the tick at the top
// of the form is on, every text of the scheda and of its order modules is written in capitals as it is typed, and
// what is already written turns into capitals when the tick is put. The server does the same on save, also without
// this file; here it is only shown at once (the class also shows in capitals what the page fills in by itself). A
// choice, a number, a date or an e-mail address is never touched. Loaded first: the capture listener runs before the
// linked fields (collegati.js, moduli.js) read what was typed.
(() => {
  'use strict';

  const box = document.querySelector('input[data-maiuscole]');
  const form = box && box.form;
  if (!form) return;

  const testuale = (el) =>
    el.form === form &&
    !el.readOnly &&
    !el.disabled &&
    Boolean(el.name) &&
    !/mail/i.test(el.name) &&
    (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text'));

  const alza = (el) => {
    const prima = el.value;
    const dopo = prima.toLocaleUpperCase('it-IT');
    if (prima === dopo) return;
    const attivo = document.activeElement === el;
    const inizio = el.selectionStart;
    const fine = el.selectionEnd;
    el.value = dopo;
    // A field that still follows its source (data-auto) keeps following it.
    if (el.dataset.auto === prima) el.dataset.auto = dopo;
    if (attivo && inizio !== null && dopo.length === prima.length)
      el.setSelectionRange(inizio, fine);
  };

  const segna = () => form.classList.toggle('form--maiuscole', box.checked);

  form.addEventListener(
    'input',
    (event) => {
      if (box.checked && testuale(event.target)) alza(event.target);
    },
    true,
  );
  box.addEventListener('change', () => {
    segna();
    if (box.checked) for (const el of form.elements) if (testuale(el)) alza(el);
  });
  segna();
})();
