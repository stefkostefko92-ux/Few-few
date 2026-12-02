// Галерията на PDF-ите — инструмент за ПРЕГЛЕД (npm run pdf:galleria). Прави всеки вид документ на
// гестионала с примерните данни на шаблона (`esempio.ts` — същите като прегледа в настройките) и ги пише в
// `<repo>/.tmp/galleria-pdf/erp/` заедно с PNG на всяка страница (pdftoppm). До тях стои галерията на
// Rilievi (`rilievi/tests/galleria-pdf.ts`): облика на документите взимаме оттам (решение на собственика,
// 2.12.2026), а двете папки една до друга са сравнението „преди/след“ на всяка стъпка.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { documentoEsempio, librettoEsempio } from "../src/lib/pdf/esempio";
import { generaPdf, type Azienda } from "../src/lib/pdf/documento";
import { generaLibretto } from "../src/lib/pdf/libretto";
import { MODELLO_PREDEFINITO, TIPI_DOCUMENTO } from "../src/lib/pdf/modello";

const OUT =
  process.argv[2] ?? join(process.cwd(), "..", ".tmp", "galleria-pdf", "erp");

const AZIENDA: Azienda = {
  ragioneSociale: "Ascensori Rossi S.r.l.",
  partitaIva: "01234567890",
  codiceFiscale: "01234567890",
  indirizzo: "Via Roma 1",
  cap: "20121",
  citta: "Milano",
  provincia: "MI",
  telefono: "02 1234567",
  email: "info@ascensorirossi.it",
  pec: "ascensorirossi@pec.it",
  iban: "IT60X0542811101000000123456",
  rea: "MI-1234567",
  capitaleSociale: "10.000,00 € i.v.",
};

async function main() {
  mkdirSync(OUT, { recursive: true });
  const documenti: Array<[string, Promise<Buffer>]> = TIPI_DOCUMENTO.filter(
    (t) => t !== "libretto",
  ).map((t) => [
    t,
    generaPdf(documentoEsempio(t, AZIENDA, MODELLO_PREDEFINITO)),
  ]);
  documenti.push([
    "libretto",
    generaLibretto(librettoEsempio(AZIENDA, MODELLO_PREDEFINITO)),
  ]);
  for (const [nome, pdf] of documenti) {
    const file = join(OUT, `${nome}.pdf`);
    writeFileSync(file, await pdf);
    const r = spawnSync("pdftoppm", [
      "-png",
      "-r",
      "70",
      file,
      join(OUT, nome),
    ]);
    console.log(`${r.status === 0 ? "✓" : "✗ (pdftoppm)"} ${file}`);
  }
}

void main();
