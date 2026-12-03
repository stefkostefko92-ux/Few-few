// Печатът на рапортите, подписани преди Фаза 3а — веднъж, при старта, преди приложението (docker-entrypoint.sh).
//   npx tsx scripts/sigilla-storici.ts
// Идемпотентно. Без ключ (`CHIAVE_SIGILLO`) не запечатва нищо и го казва; стартът продължава — подписването е
// изключено, а `/api/readyz` го показва.
import { sigillaStorici } from "../src/lib/rapporto/storici-db";
import { prisma } from "../src/lib/prisma";

sigillaStorici()
  .then(({ sigillati, motivo }) => {
    if (motivo)
      console.warn(
        `[sigilla-storici] nessun sigillo: ${motivo} — firma dei rapportini disattivata finché CHIAVE_SIGILLO non è corretta`,
      );
    else console.log(`[sigilla-storici] sigillati: ${sigillati}`);
  })
  .catch((e) => {
    console.error("[sigilla-storici] errore:", e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
