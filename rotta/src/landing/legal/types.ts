import type { LegalId } from '../site.js';

/**
 * Текстът на правна страница, писана за сайта (поверителност, данни за фирмата, достъпност; SPEC инв. 88).
 * Всяко твърдение описва това, което кодът и сървърът правят днес. Връзките към другите правни страници са
 * отделно поле — текстът се екранира изцяло.
 */
export interface LegalSection {
  h2: string;
  paras: string[];
  items?: string[];
  links?: { id: LegalId; label: string }[];
}

export interface LegalText {
  title: string;
  description: string;
  keywords: string[];
  h1: string;
  intro: string;
  sections: LegalSection[];
}

/** SEO на страниците с договора — самият текст идва от `src/contract/` или от превода. */
export interface ContractMeta {
  title: string;
  description: string;
  keywords: string[];
}
