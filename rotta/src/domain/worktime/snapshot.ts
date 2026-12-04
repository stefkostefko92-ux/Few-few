import { createHash } from 'node:crypto';

/** Снимката на затворения месец (SPEC инв. 91): детерминиран JSON (ключовете по азбучен ред) и SHA-256. */

function normalize(v: unknown): unknown {
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(normalize);
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = normalize(x);
    }
    return out;
  }
  return v;
}

export const canonicalJson = (v: unknown): string => JSON.stringify(normalize(v));

export const sha256Hex = (s: string): string =>
  createHash('sha256').update(s, 'utf8').digest('hex');
