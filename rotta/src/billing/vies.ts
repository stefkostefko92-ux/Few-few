import { z } from 'zod';

/**
 * ДДС номерът във VIES на Европейската комисия (SPEC инв. 66; както в rilievi): `POST /check-vat-number` с
 * номера на клиента и нашия като заявител — така VIES дава номер на консултацията (доказателството). Грешките
 * идват и с HTTP 200 (`actionSucceed: false`). Никога не хвърля: мрежа и нечетим отговор са „unavailable“.
 */

export const VIES_URL = 'https://ec.europa.eu/taxation_customs/vies/rest-api';

export type ViesResult =
  | {
      kind: 'valid';
      requestId: string | null;
      at: Date;
      name: string | null;
      address: string | null;
    }
  | { kind: 'invalid' }
  | { kind: 'unavailable'; code: string };

const Answer = z
  .object({
    valid: z.boolean(),
    requestDate: z.string().max(40).optional(),
    requestIdentifier: z.string().max(60).optional(),
    name: z.string().max(2000).optional(),
    address: z.string().max(4000).optional(),
  })
  .passthrough();
const Failure = z
  .object({
    actionSucceed: z.literal(false),
    errorWrappers: z.array(z.object({ error: z.string().max(60) }).passthrough()).optional(),
  })
  .passthrough();

/** „---“ и празното са „не се съобщава“. */
const clean = (v: string | undefined, max: number): string | null => {
  const s = (v ?? '')
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s === '' || /^-+$/.test(s) ? null : s.slice(0, max);
};

export async function checkVies(
  base: string,
  vatNumber: string,
  requester: string,
  timeoutMs = 12_000,
): Promise<ViesResult> {
  const m = /^([A-Z]{2})([0-9A-Z]{2,13})$/.exec(vatNumber);
  if (!m) return { kind: 'invalid' };
  let raw: unknown;
  try {
    const res = await fetch(`${base}/check-vat-number`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        countryCode: m[1],
        vatNumber: m[2],
        requesterMemberStateCode: requester.slice(0, 2),
        requesterNumber: requester.slice(2),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    raw = (await res.json()) as unknown;
  } catch {
    return { kind: 'unavailable', code: 'network' };
  }
  const failure = Failure.safeParse(raw);
  if (failure.success) {
    const code = (failure.data.errorWrappers?.[0]?.error ?? '')
      .replace(/[^A-Z_]/g, '')
      .slice(0, 40);
    if (code === 'INVALID_INPUT') return { kind: 'invalid' };
    return { kind: 'unavailable', code: code || 'error' };
  }
  const a = Answer.safeParse(raw);
  if (!a.success) return { kind: 'unavailable', code: 'response' };
  if (!a.data.valid) return { kind: 'invalid' };
  const when = a.data.requestDate ? new Date(a.data.requestDate) : new Date();
  return {
    kind: 'valid',
    requestId: clean(a.data.requestIdentifier, 40),
    at: Number.isNaN(when.getTime()) ? new Date() : when,
    name: clean(a.data.name, 300),
    address: clean(a.data.address, 500),
  };
}
