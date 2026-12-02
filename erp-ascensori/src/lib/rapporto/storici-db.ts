// Печатът на рапортите, подписани ПРЕДИ Фаза 3а (docs/spec/rapporto-intervento.md, т. 9 — F1).
//
// Пуска се ВЕДНЪЖ при всеки старт, преди приложението (`scripts/sigilla-storici.ts` в entrypoint-а), и е
// идемпотентно: взима само `storicoDaSigillare = true` и го сваля в същия условен UPDATE. Етикетът е отделен
// (`erp/rapporto/legacy/v1`): печатът доказва „непроменено от деплоя“, не „от подписа“ — тогава печат не е имало.

import { prisma } from "@/lib/prisma";
import { chiaviDaEnv, motivoFirmaDisattivata } from "@/lib/rapporto/conferma";
import {
  datiSigilloDi,
  dimenticaKid,
  hashImmagineFirma,
  includeRapporto,
  kidPresenti,
} from "@/lib/rapporto/conferma-db";
import {
  ETICHETTA_STORICO,
  contenutoDaRiga,
  improntaContenuto,
  istantaneaDa,
} from "@/lib/rapporto/impronta";
import { kidDi, sigilloDi } from "@/lib/rapporto/sigillo";

const LOTTO = 200;

export async function sigillaStorici(
  env: Record<string, string | undefined> = process.env,
): Promise<{ sigillati: number; motivo: string | null }> {
  const chiavi = chiaviDaEnv(env);
  const motivo = motivoFirmaDisattivata(chiavi, await kidPresenti());
  if (motivo || !chiavi.attuale) return { sigillati: 0, motivo };
  const chiave = chiavi.attuale;

  let sigillati = 0;
  for (;;) {
    const lotto = await prisma.rapportino.findMany({
      where: { storicoDaSigillare: true, confermatoAt: null },
      include: includeRapporto,
      orderBy: { id: "asc" },
      take: LOTTO,
    });
    if (!lotto.length) break;
    const primaDelLotto = sigillati;
    for (const r of lotto) {
      const istantanea = istantaneaDa(r, r.firmatarioRuolo);
      const impronta = await improntaContenuto(
        contenutoDaRiga(r, istantanea),
        ETICHETTA_STORICO,
      );
      const confermatoAt = new Date();
      const campi = {
        numero: r.numero,
        firmaTecnicoHash: null,
        // Пикселите, ако е PNG от платното; иначе — хешът на самия низ: печатът покрива и образа отпреди.
        firmaClienteHash: hashImmagineFirma(r.firmaCliente),
        firmaTecnicoNome: null,
        firmatarioNome: r.firmatarioNome,
        confermatoDa: null,
      };
      const upd = await prisma.rapportino.updateMany({
        where: {
          id: r.id,
          storicoDaSigillare: true,
          confermatoAt: null,
          updatedAt: r.updatedAt,
        },
        data: {
          firmaClienteHash: campi.firmaClienteHash,
          istantanea: istantanea as object,
          impronta,
          sigillo: sigilloDi(
            chiave,
            // Истинският час на подписа отпреди влиза под печата — PDF-ът го показва.
            datiSigilloDi(campi, impronta, confermatoAt, r.firmatoAt as Date),
          ),
          sigilloKid: kidDi(chiave),
          etichettaSigillo: ETICHETTA_STORICO,
          confermatoAt,
          storicoDaSigillare: false,
        },
      });
      sigillati += upd.count;
    }
    // Ред, сменен по време на пуска, остава за следващия старт — без безкраен цикъл върху него.
    if (lotto.length < LOTTO || sigillati === primaDelLotto) break;
  }
  if (sigillati) dimenticaKid();
  return { sigillati, motivo: null };
}
