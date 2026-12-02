// Шрифтът на документите (docs/spec/pdf-stile-rilievi.md, т. 1).
//
// DejaVu Sans — същият като в Rilievi — се чете от `PDF_FONT_DIR` (в образа:
// пакетът `fonts-dejavu-core`) и се вгражда във файла. Без файловете документът
// излиза с Helvetica: шрифт, който липсва на машината, не бива да спре фактурата.
// Стандартните шрифтове на шаблона (Helvetica, Times, Courier) не искат файл.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CARATTERI, type Carattere } from "@/lib/pdf/modello";

const CARTELLA_PREDEFINITA = "/usr/share/fonts/truetype/dejavu";

interface FileDejaVu {
  normale: Buffer;
  grassetto: Buffer;
}

/** По папка: файловете се четат веднъж за процеса, и липсата им също. */
const letti = new Map<string, FileDejaVu | null>();

function fileDejaVu(): FileDejaVu | null {
  const cartella = process.env.PDF_FONT_DIR || CARTELLA_PREDEFINITA;
  if (!letti.has(cartella)) {
    try {
      letti.set(cartella, {
        normale: readFileSync(join(cartella, "DejaVuSans.ttf")),
        grassetto: readFileSync(join(cartella, "DejaVuSans-Bold.ttf")),
      });
    } catch {
      letti.set(cartella, null);
    }
  }
  return letti.get(cartella) ?? null;
}

export interface Caratteri {
  normale: string;
  grassetto: string;
  /** DejaVu в `fonts-dejavu-core` няма наклонен — тогава е обикновеният. */
  corsivo: string;
}

/** Регистрира шрифта на шаблона в документа и връща имената за `pdf.font()`. */
export function registraCaratteri(
  pdf: PDFKit.PDFDocument,
  carattere: Carattere,
): Caratteri {
  if (carattere === "DejaVu") {
    const f = fileDejaVu();
    if (!f) return CARATTERI.Helvetica;
    pdf.registerFont(CARATTERI.DejaVu.normale, f.normale);
    pdf.registerFont(CARATTERI.DejaVu.grassetto, f.grassetto);
  }
  return CARATTERI[carattere];
}
