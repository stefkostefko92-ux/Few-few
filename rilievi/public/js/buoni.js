// The buono di lavoro form (views/buoni/form.ejs): "Aggiungi un lavoro" and "Aggiungi un materiale" add an empty
// row from their <template> (the place in the form is the next free index; the number shown is the row's
// position), up to the sheet's maximum. Without JavaScript the server always gives a few empty rows and saving
// adds more.
(() => {
  for (const righe of document.querySelectorAll('[data-buono-righe]')) {
    const tipo = righe.dataset.buonoRighe;
    const aggiungi = document.querySelector(`[data-buono-aggiungi="${tipo}"]`);
    const modello = document.querySelector(`[data-buono-modello="${tipo}"]`);
    if (!aggiungi || !modello) continue;
    const max = Number(righe.dataset.max) || 30;
    let prossimo = Number(righe.dataset.prossimo) || 0;
    const conta = () => righe.querySelectorAll(':scope > [data-buono-riga]').length;
    const aggiorna = () => {
      aggiungi.disabled = conta() >= max;
    };
    const hint = righe.parentElement?.querySelector('[data-buono-senza-js]');
    if (hint) hint.hidden = true;
    aggiungi.hidden = false;
    aggiorna();

    aggiungi.addEventListener('click', () => {
      if (conta() >= max) return;
      const html = modello.innerHTML
        .replaceAll('__i__', String(prossimo))
        .replaceAll('__n__', String(conta() + 1));
      prossimo += 1;
      const box = document.createElement('ol');
      box.innerHTML = html.trim();
      const riga = box.firstElementChild;
      if (!riga) return;
      righe.append(riga);
      riga.dispatchEvent(new CustomEvent('rilievi:firma', { bubbles: true }));
      riga.querySelector('select, textarea, input:not([type=hidden])')?.focus();
      aggiorna();
    });
  }
})();
