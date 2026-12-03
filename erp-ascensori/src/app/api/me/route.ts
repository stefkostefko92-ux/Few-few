// Текущата сесия — за интерфейса (име, роля, втори фактор). 401 при липса.
//
// Нарочно с `richiedeSessione`, не с `richiedeRuolo`: потребител, който дължи
// втори фактор, трябва да може да прочете точно това — че го дължи.
import { ok, gestito } from "@/lib/api";
import { richiedeSessione } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  mfaObbligatorio,
  accessoBloccatoSenzaMfa,
  passwordScaduta,
} from "@/lib/password-policy";

export const GET = gestito(async () => {
  const s = await richiedeSessione();
  const u = await prisma.user.findUnique({
    where: { id: s.sub },
    select: { ruolo: true, totpAttivo: true, passwordCambiataAt: true },
  });
  // Фирмата, в която MASTER работи — за лентата отгоре на всяка страница.
  const azienda =
    s.tenantIdProprio !== undefined && s.tenantId
      ? await prisma.tenant.findUnique({
          where: { id: s.tenantId },
          select: { id: true, ragioneSociale: true },
        })
      : null;
  const ruolo = u?.ruolo ?? s.ruolo;
  const totpAttivo = Boolean(u?.totpAttivo);
  return ok({
    id: s.sub,
    /** Фирмата на сесията — влиза в отпечатъка на рапорта, сметнат на телефона (docs/spec/rapporto-intervento.md, т. 10). */
    tenantId: s.tenantId ?? null,
    nome: s.nome,
    ruolo,
    totpAttivo,
    mfaObbligatoria: mfaObbligatorio(ruolo),
    /** Дължи ли го СЕГА: интерфейсът води към „Sicurezza", докато е вярно. */
    mfaRichiesto: accessoBloccatoSenzaMfa(ruolo, totpAttivo),
    /** Изтекла по срока на политиката: „Sicurezza" предлага смяната. */
    passwordScaduta: passwordScaduta(u?.passwordCambiataAt),
    aziendaContesto: azienda,
  });
});
