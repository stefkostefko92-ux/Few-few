import type { TrasfertaCorrection, TrasfertaDay } from '@/api/trasferte';
import { AMOUNT_SOURCES, TRASFERTA_BANDS, TRASFERTA_WARNINGS } from '@/api/trasferte';
import type { Translate } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { hm } from './format';

/** Командировките на екрана (SPEC инв. 93): часове „12:30“, лентата „6–12 h“, сигналите с текст. */

/** Нулата също се показва: „0:00 all'estero“ е данни, не празно. */
export const hours = (min: number): string => (min === 0 ? '0:00' : hm(min));

const KNOWN_BANDS = new Set<string>(TRASFERTA_BANDS);
const KNOWN_WARNINGS = new Set<string>(TRASFERTA_WARNINGS);

/** „6–12 h“; без лента (под 6 часа) — „< 6 h“; непозната лента от по-нов сървър — самият код. */
export function bandLabel(band: string | null, t: Translate): string {
  if (band === null) return t('trf.band.none');
  return KNOWN_BANDS.has(band) ? t(`trf.band.${band}` as MessageKey) : band;
}

export const trfWarning = (code: string, t: Translate): string =>
  KNOWN_WARNINGS.has(code) ? t(`trf.warn.${code}` as MessageKey) : code;

const KNOWN_SOURCES = new Set<string>(AMOUNT_SOURCES);

/** „CCNL art. 62“ или „tariffa aziendale“; непознат източник от по-нов сървър — самият код. */
export const amountSourceLabel = (source: string, t: Translate): string =>
  KNOWN_SOURCES.has(source) ? t(`trf.source.${source}` as MessageKey) : source;

/** Белезите на деня: нощувка, осигурена храна и подслон, храна в базата, поправка. */
export function dayFlags(d: TrasfertaDay, t: Translate): string[] {
  return [
    d.overnight ? t('trf.flag.overnight') : null,
    d.continues ? t('trf.flag.continues') : null,
    d.mealProvided ? t('trf.flag.meal') : null,
    d.lodgingProvided ? t('trf.flag.lodging') : null,
    d.mealAtBase ? t('trf.flag.mealAtBase') : null,
    d.corrected ? t('trf.flag.corrected') : null,
  ].filter((x): x is string => x !== null);
}

/** Какво сменя поправката — само полетата, които офисът е задал. */
export function correctionParts(c: TrasfertaCorrection, t: Translate): string[] {
  return [
    c.excluded ? t('trf.fix.excluded') : null,
    c.awayMin !== null ? t('trf.fix.away', { hm: hours(c.awayMin) }) : null,
    c.abroadMin !== null ? t('trf.fix.abroad', { hm: hours(c.abroadMin) }) : null,
    c.overnight === null ? null : t(c.overnight ? 'trf.fix.overnightYes' : 'trf.fix.overnightNo'),
    c.mealProvided ? t('trf.flag.meal') : null,
    c.lodgingProvided ? t('trf.flag.lodging') : null,
    c.mealAtBase ? t('trf.flag.mealAtBase') : null,
  ].filter((x): x is string => x !== null);
}

/** „12“ или „12:30“ → минути, до 25 часа (денят на смяната на часа, като на сървъра); празно → null; друго → NaN. */
export function dayMinOf(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const m = /^(\d{1,2})(?:[:.,](\d{2}))?$/.exec(s);
  if (!m || Number(m[2] ?? 0) > 59) return Number.NaN;
  const min = Number(m[1]) * 60 + Number(m[2] ?? 0);
  return min <= 1500 ? min : Number.NaN;
}
