import type { LandingLang } from '../content.js';
import type { FeatureId } from '../site.js';

/**
 * Текстът на една функция (SPEC инв. 88). Всяко твърдение е за нещо, което Rotta прави днес; правните изводи
 * остават за фирмата и консултанта ѝ.
 */
export interface FeatureText {
  /** Краткото име: хлебни трохи, картата в раздела, меню. */
  name: string;
  /** Едно изречение за картата в раздела. */
  summary: string;
  title: string;
  description: string;
  keywords: string[];
  h1: string;
  lead: string;
  sections: { h2: string; text: string; points?: string[] }[];
  howto: { h2: string; steps: { name: string; text: string }[] };
  faq: { q: string; a: string }[];
  img?: { src: string; alt: string; width: number; height: number };
}

export type Feature = Record<LandingLang, FeatureText>;

export interface HubText {
  title: string;
  description: string;
  keywords: string[];
  h1: string;
  lead: string;
  /** Текстът на връзката в картата на функция. */
  more: string;
  /** Заглавието на въпросите на страницата на функция. */
  faqH2: string;
  /** Заглавието на връзките към другите функции. */
  others: string;
}

export type Features = Record<FeatureId, Feature>;
