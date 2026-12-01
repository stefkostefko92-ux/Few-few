// CSV за „Importa dati“ (docs/spec/importazione.md) — ЧИСТО, линейно.
//
// RFC 4180: кавички, удвоена кавичка вътре, нов ред в кавички. Разделителят е
// `;` (италианският Excel) или `,` — решава първият ред извън кавичките. Един
// проход по знаците: незатворена кавичка стига до края, без да се връща назад.

function separatore(testo: string): ";" | "," {
  let pv = 0;
  let v = 0;
  let inQ = false;
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ && (c === "\n" || c === "\r")) break;
    else if (!inQ && c === ";") pv++;
    else if (!inQ && c === ",") v++;
  }
  return pv >= v ? ";" : ",";
}

/** Редовете като масиви от клетки; празните редове отпадат. */
export function leggiCsv(testo: string): string[][] {
  const t = testo.charCodeAt(0) === 0xfeff ? testo.slice(1) : testo;
  const sep = separatore(t);
  const righe: string[][] = [];
  let riga: string[] = [];
  let cella = "";
  let inQ = false;
  const chiudiRiga = () => {
    riga.push(cella);
    cella = "";
    if (riga.length > 1 || riga[0] !== "") righe.push(riga);
    riga = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cella += '"';
          i++;
        } else inQ = false;
      } else cella += c;
    } else if (c === '"') inQ = true;
    else if (c === sep) {
      riga.push(cella);
      cella = "";
    } else if (c === "\n") chiudiRiga();
    else if (c === "\r") {
      if (t[i + 1] === "\n") i++;
      chiudiRiga();
    } else cella += c;
  }
  if (cella !== "" || riga.length) chiudiRiga();
  return righe;
}
