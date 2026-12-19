// The wrap angle from the quotes, while the form is being filled (views/argano/_avvolgimento.ejs).
// The browser does not compute anything: it sends the fields to /calcolo-argano/avvolgimento.json and shows
// what the server answers (the same reading the save does — src/argano/anteprima.ts), so the formula never
// reaches the page. While the quotes are read, "Angolo di avvolgimento" is written by the server and read-only;
// without them it is typed by hand again (what was typed before comes back). The warnings for a pulley under
// 40 × the rope diameter show for any machine room. Without this file the page shows what the server
// computed when it was drawn, and the save does the rest.
(() => {
  'use strict';

  const blocco = document.querySelector('[data-avvolgimento]');
  const form = blocco ? blocco.closest('form') : null;
  const angolo = document.getElementById('f-angoloAvvolgimento');
  if (!blocco || !form || !(angolo instanceof HTMLInputElement)) return;

  const CAMPI = [
    'macchina',
    'diametroPuleggia',
    'avvolgimentoA',
    'avvolgimentoCalata',
    'avvolgimentoD2',
    'diametroRinvio',
    'fune',
    'altroD',
    'funiDiametro',
  ];
  const url = blocco.dataset.url;
  const hint = document.getElementById('hint-angoloAvvolgimento');
  const righe = blocco.querySelector('[data-avv-righe]');
  const errore = blocco.querySelector('[data-avv-errore]');
  const avvisi = document.querySelector('[data-avv-avvisi]');
  let aMano = angolo.readOnly ? '' : angolo.value;
  let timer = 0;
  let ultima = 0;

  const descritto = (on) => {
    const ids = (angolo.getAttribute('aria-describedby') || '')
      .split(' ')
      .filter((x) => x && x !== 'hint-angoloAvvolgimento');
    if (on && hint) ids.unshift(hint.id);
    if (ids.length) angolo.setAttribute('aria-describedby', ids.join(' '));
    else angolo.removeAttribute('aria-describedby');
  };

  const isStringa = (x) => typeof x === 'string';
  const valida = (r) =>
    r !== null &&
    typeof r === 'object' &&
    typeof r.attivo === 'boolean' &&
    (r.angolo === null || isStringa(r.angolo)) &&
    (r.errore === null || isStringa(r.errore)) &&
    Array.isArray(r.avvisi) &&
    r.avvisi.every(isStringa) &&
    Array.isArray(r.righe) &&
    r.righe.every((x) => x && isStringa(x.etichetta) && isStringa(x.valore) && isStringa(x.unita));

  const mostra = (r) => {
    if (r.attivo) {
      if (!angolo.readOnly) aMano = angolo.value;
      angolo.readOnly = true;
      angolo.value = r.angolo || '';
    } else if (angolo.readOnly) {
      angolo.readOnly = false;
      angolo.value = aMano;
    }
    if (hint) hint.hidden = !r.attivo;
    descritto(r.attivo);

    if (errore) {
      errore.textContent = r.errore || '';
      errore.hidden = !r.errore;
    }
    if (righe) {
      righe.replaceChildren(
        ...r.righe.map((x) => {
          const div = document.createElement('div');
          const dt = document.createElement('dt');
          const dd = document.createElement('dd');
          dt.textContent = x.etichetta;
          dd.textContent = `${x.valore} ${x.unita}`;
          div.append(dt, dd);
          return div;
        }),
      );
      righe.hidden = r.righe.length === 0;
    }
    if (avvisi) {
      avvisi.replaceChildren(
        ...r.avvisi.map((testo) => {
          const p = document.createElement('p');
          p.className = 'avviso-puleggia';
          p.textContent = testo;
          return p;
        }),
      );
    }
  };

  const chiedi = async () => {
    const n = ++ultima;
    const query = new URLSearchParams();
    for (const nome of CAMPI) {
      const el = form.elements.namedItem(nome);
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement)
        query.set(nome, el.value.slice(0, 40));
    }
    try {
      const res = await fetch(`${url}?${query}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok || n !== ultima) return;
      const r = await res.json();
      if (n === ultima && valida(r)) mostra(r);
    } catch {
      // Without network the page keeps what it shows; the save checks everything again.
    }
  };

  const programma = (event) => {
    const t = event.target;
    if (
      !(t instanceof HTMLInputElement || t instanceof HTMLSelectElement) ||
      !CAMPI.includes(t.name)
    )
      return;
    clearTimeout(timer);
    timer = setTimeout(chiedi, 300);
  };
  form.addEventListener('input', programma);
  form.addEventListener('change', programma);

  // Typed by hand while the quotes are not read: remembered, so it comes back when A and calata are emptied.
  angolo.addEventListener('input', () => {
    if (!angolo.readOnly) aMano = angolo.value;
  });
})();
