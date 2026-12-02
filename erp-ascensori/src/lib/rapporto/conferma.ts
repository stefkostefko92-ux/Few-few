// Потвърждението на рапорта — чистите решения (docs/spec/rapporto-intervento.md, т. 2, 6): ключовете на печата и
// снимката на показаното. Базата и маршрутът са в `conferma-db.ts` и `api/rapportini/[id]/conferma`.

import { kidDi } from "@/lib/rapporto/sigillo";

const MIN_CHIAVE = 32;

export interface ChiaviSigillo {
  /** Подписва и проверява. */
  attuale?: string;
  /** Само проверява — печатите отпреди ротацията. */
  precedente?: string;
}

/**
 * Ключовете от средата. Сегашният — само ако е дълъг и различен от ключовете на сесията и на одита: един ключ за
 * две цели значи, че изтичането на единия подправя и другото (F7).
 */
export function chiaviDaEnv(
  env: Record<string, string | undefined>,
): ChiaviSigillo {
  const a = env.CHIAVE_SIGILLO;
  const attuale =
    a &&
    a.length >= MIN_CHIAVE &&
    a !== env.AUDIT_HMAC_KEY &&
    a !== env.SESSION_SECRET
      ? a
      : undefined;
  const p = env.CHIAVE_SIGILLO_PRECEDENTE;
  const precedente = p && p.length >= MIN_CHIAVE && p !== a ? p : undefined;
  return { attuale, precedente };
}

export type MotivoDisattivata = "chiave_assente" | "chiave_sconosciuta";

/**
 * Защо подписването е изключено (`null` — не е). Ключ, чийто `kid` не е на нито един печат, докато печати има, е
 * почти сигурно нов ключ по погрешка (нов `.env` без бекъпа): с него старите печати стават „verifica impossibile“,
 * а новите — неразличими от подправени. Затова спира, докато човек не върне ключа или не зададе предишния.
 */
export function motivoFirmaDisattivata(
  chiavi: ChiaviSigillo,
  kidPresenti: readonly string[],
): MotivoDisattivata | null {
  if (!chiavi.attuale) return "chiave_assente";
  if (!kidPresenti.length) return null;
  const noti = [chiavi.attuale, chiavi.precedente]
    .filter((k): k is string => !!k)
    .map(kidDi);
  return kidPresenti.some((k) => noti.includes(k))
    ? null
    : "chiave_sconosciuta";
}

// Снимката е и в браузъра (офлайн прегледът) — живее при отпечатъка.
export { istantaneaDa, type RelazioniRapporto } from "@/lib/rapporto/impronta";
