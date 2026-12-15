import type { PalletTerms, PalletType } from '@/api/cargo-schemas';

/** Палетите на спирката в редактора (SPEC инв. 100): текст, докато не се запише. */
export interface PalletDraft {
  type: '' | PalletType;
  name: string;
  count: string;
  quality: string;
  terms: PalletTerms;
}

export const emptyPallets = (): PalletDraft => ({
  type: '',
  name: '',
  count: '',
  quality: '',
  terms: 'EXCHANGE',
});

export function palletDraftOf(s: {
  palletType?: PalletType | null;
  palletTypeName?: string | null;
  palletCount?: number | null;
  palletQuality?: string | null;
  palletTerms?: PalletTerms | null;
}): PalletDraft {
  return {
    type: s.palletType ?? '',
    name: s.palletTypeName ?? '',
    count: s.palletCount == null ? '' : String(s.palletCount),
    quality: s.palletQuality ?? '',
    terms: s.palletTerms ?? 'EXCHANGE',
  };
}

export const countOf = (v: string): number | null =>
  /^\d{1,5}$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 10_000 ? Number(v) : null;

/** Видът и броят — заедно; „Altro“ иска име (сървърът проверява пак). */
export function palletsInvalid(p: PalletDraft): boolean {
  if (!p.type) return p.count.trim() !== '';
  if (countOf(p.count) === null) return true;
  return p.type === 'OTHER' && !p.name.trim();
}

export function palletInput(p: PalletDraft) {
  const on = p.type !== '' && !palletsInvalid(p);
  return {
    palletType: on ? (p.type as PalletType) : null,
    palletTypeName: on && p.type === 'OTHER' ? p.name.trim() : null,
    palletCount: on ? countOf(p.count) : null,
    palletQuality: on && p.quality.trim() ? p.quality.trim() : null,
    palletTerms: on ? p.terms : null,
  };
}
