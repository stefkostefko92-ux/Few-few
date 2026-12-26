import { afterEach, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { api, ApiError } from '@/api/client';

/** 204 без тяло (изтриване на commessa или тарифа) е успех, а не грешка при разчитането на JSON. */
afterEach(() => vi.unstubAllGlobals());

test('a 204 without a body resolves', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  await expect(api('DELETE', '/commesse/k1', z.unknown())).resolves.toBeNull();
});

test('a 200 that does not match the schema is still BAD_RESPONSE', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ x: 1 }), { status: 200 })),
  );
  const err = await api('GET', '/x', z.object({ y: z.number() })).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect((err as ApiError).code).toBe('BAD_RESPONSE');
});
