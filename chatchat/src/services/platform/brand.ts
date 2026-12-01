import { createHash } from 'node:crypto';
import { detectMime, imageSize } from '../filetype.js';
import { DEFAULT_PRODUCT_NAME, type EffectiveSettings } from './effective.js';

/**
 * Марката от мастър панела (AC-PS-10, 11): `/brand.css` носи САМО две custom properties (цветове,
 * проверени при записа — CSP не се отслабва, без inline стил); логото е растер по магическите
 * байтове (SVG никога — правило на собственика), с тавани и антивирус преди запис.
 */

export const LOGO_MAX_BYTES = 256 * 1024;
export const LOGO_MAX_PX = 1024;
const LOGO_MIMES = new Set(['image/png', 'image/webp', 'image/jpeg']);

export type LogoCheck =
  | { ok: true; mime: string; width: number; height: number; sha256: string }
  | { ok: false; status: 400 | 413 | 415 | 422; code: string };

/** Тип по магическите байтове (заглавката и името не значат нищо), размер от заглавката. */
export function checkLogo(bytes: Buffer): LogoCheck {
  if (bytes.length === 0) return { ok: false, status: 400, code: 'invalid_input' };
  if (bytes.length > LOGO_MAX_BYTES) return { ok: false, status: 413, code: 'payload_too_large' };
  const mime = detectMime('PHOTO', bytes);
  if (!mime || !LOGO_MIMES.has(mime)) return { ok: false, status: 415, code: 'unsupported_type' };
  const size = imageSize(mime, bytes);
  if (!size) return { ok: false, status: 415, code: 'unsupported_type' };
  if (size.width > LOGO_MAX_PX || size.height > LOGO_MAX_PX) {
    return { ok: false, status: 422, code: 'logo_too_large' };
  }
  return {
    ok: true,
    mime,
    width: size.width,
    height: size.height,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

/** Само две свойства — стойностите са проверени `#rrggbb` (schema.ts), нищо друго не влиза. */
export function brandCss(eff: EffectiveSettings): string {
  return `:root{--brand-accent:${eff.brand.accent.value};--brand-on-accent:${eff.brand.onAccent}}\n`;
}

export function brandEtag(eff: EffectiveSettings): string {
  return `"brand-${eff.version}-${eff.brand.accent.value.slice(1)}"`;
}

/** Публичните полета за `/api/v1/meta` (екранът за вход, писмата). */
export function brandMeta(eff: EffectiveSettings | null): {
  productName: string;
  logo: string | null;
} {
  if (!eff) return { productName: DEFAULT_PRODUCT_NAME, logo: null };
  return {
    productName: eff.brand.productName.value,
    logo: eff.brand.logoVersion === null ? null : `/brand/logo?v=${eff.brand.logoVersion}`,
  };
}
