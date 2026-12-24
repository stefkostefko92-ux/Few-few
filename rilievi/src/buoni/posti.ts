import { FIRME_FINALI, VERIFICHE, type FirmaFinale, type VerificaKey } from './voci.js';

/**
 * Мястото на подпис на листа: редът с работа (`l-<id на реда>`), проверката при предаването (`v-<ключ>`) или
 * подписът долу (`f-<ключ>`). Едно място — най-много един подпис (`@@unique([buonoId, posto])`).
 */
export const postoLavoro = (id: string): string => `l-${id}`;
export const postoVerifica = (key: VerificaKey): string => `v-${key}`;
export const postoFinale = (key: FirmaFinale): string => `f-${key}`;

const POSTO = new RegExp(
  `^(?:l-[0-9a-f]{8}|v-(?:${VERIFICHE.join('|')})|f-(?:${FIRME_FINALI.join('|')}))$`,
);

export type TipoPosto = 'lavoro' | 'verifica' | 'finale';

/** Видът на мястото, или null — не е място на подпис. */
export function tipoPosto(value: unknown): TipoPosto | null {
  if (typeof value !== 'string' || !POSTO.test(value)) return null;
  return value.startsWith('l-') ? 'lavoro' : value.startsWith('v-') ? 'verifica' : 'finale';
}
