import type { Block } from '../../contract/document.js';
import { TRANSLATED_VERSION } from './common.js';
import { conditionsBg } from './conditions.bg.js';
import { conditionsEn } from './conditions.en.js';
import { dpaBg } from './dpa.bg.js';
import { dpaEn } from './dpa.en.js';

/**
 * Преводите на договора за страниците /en/ и /bg/ (SPEC инв. 88). Само за информация: обвързващ е италианският
 * текст от `src/contract/` (същият източник като PDF-а). Версията е тази, от която е направен преводът.
 */
export interface ContractTranslation {
  version: string;
  conditions: Block[];
  dpa: Block[];
}

export const CONTRACT_TRANSLATIONS: Record<'en' | 'bg', ContractTranslation> = {
  en: { version: TRANSLATED_VERSION, conditions: conditionsEn(), dpa: dpaEn() },
  bg: { version: TRANSLATED_VERSION, conditions: conditionsBg(), dpa: dpaBg() },
};
