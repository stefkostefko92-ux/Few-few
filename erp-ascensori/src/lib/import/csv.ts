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

/**
 * Редовете и номерът на ФИЗИЧЕСКИЯ ред във файла, на който всеки започва:
 * празните редове отпадат, а клетка в кавички може да има няколко реда —
 * „Riga N“ в прегледа трябва да е редът, който човекът вижда в Excel.
 */
export function leggiCsvNumerato(testo: string): {
  righe: string[][];
  numeri: number[];
} {
  const t = testo.charCodeAt(0) === 0xfeff ? testo.slice(1) : testo;
  const sep = separatore(t);
  const righe: string[][] = [];
  const numeri: number[] = [];
  let riga: string[] = [];
  let cella = "";
  let inQ = false;
  let linea = 1;
  let inizio = 1;
  const chiudiRiga = () => {
    riga.push(cella);
    cella = "";
    if (riga.length > 1 || riga[0] !== "") {
      righe.push(riga);
      numeri.push(inizio);
    }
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
      } else {
        if (c === "\n") linea++;
        cella += c;
      }
    } else if (c === '"') inQ = true;
    else if (c === sep) {
      riga.push(cella);
      cella = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      chiudiRiga();
      linea++;
      inizio = linea;
    } else cella += c;
  }
  if (cella !== "" || riga.length) chiudiRiga();
  return { righe, numeri };
}

/** Редовете като масиви от клетки; празните редове отпадат. */
export function leggiCsv(testo: string): string[][] {
  return leggiCsvNumerato(testo).righe;
}
