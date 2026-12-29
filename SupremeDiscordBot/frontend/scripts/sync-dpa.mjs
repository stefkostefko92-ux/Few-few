// frontend/scripts/sync-dpa.mjs
// Копира договора legal/DPA.md в src/data/dpaText.js (3.25.1, ТС5.1). Образът на таблото се строи само от
// frontend/ и не вижда legal/, затова текстът пътува като модул. Източникът е само legal/DPA.md; след всяка
// промяна там пусни: node frontend/scripts/sync-dpa.mjs. Разминаване → tos3251.test.js пада.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const md = readFileSync(join(here, "..", "..", "legal", "DPA.md"), "utf8");
const lines = md.split("\n").map((l) => `  ${JSON.stringify(l)},`).join("\n");
writeFileSync(join(here, "..", "src", "data", "dpaText.js"),
  `// frontend/src/data/dpaText.js\n// ГЕНЕРИРАН от legal/DPA.md (scripts/sync-dpa.mjs) — не се редактира на ръка.\nexport const DPA_MD = [\n${lines}\n].join("\\n");\n`);
console.log("[sync-dpa] src/data/dpaText.js е обновен");
