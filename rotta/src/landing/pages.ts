import type { LandingLang } from './content.js';
import { renderFeature, renderHub } from './features/render.js';
import { renderLegal } from './legal/render.js';
import { renderLanding, type LandingPlan } from './render.js';
import { FEATURE_IDS, LEGAL_IDS, type FeatureId, type LegalId, type PageId } from './site.js';

/** Една входна точка за всяка страница от регистъра (SPEC инв. 88). */
export interface SiteContext {
  origin: string;
  plans: LandingPlan[];
}

const featureOf = (id: PageId): FeatureId | undefined =>
  FEATURE_IDS.find((f) => `feature:${f}` === id);
const legalOf = (id: PageId): LegalId | undefined => LEGAL_IDS.find((l) => l === id);

export function renderPage(id: PageId, lang: LandingLang, ctx: SiteContext): string {
  if (id === 'home') return renderLanding(lang, ctx.plans, ctx.origin);
  if (id === 'features') return renderHub(lang, ctx.origin);
  const feature = featureOf(id);
  if (feature) return renderFeature(feature, lang, ctx.origin);
  const legal = legalOf(id);
  if (legal) return renderLegal(legal, lang, ctx.origin);
  throw new Error(`unknown page ${id}`);
}
