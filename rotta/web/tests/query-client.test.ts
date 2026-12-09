import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import { createQueryClient } from '@/api/query-client';

/** Изключен модул от друга сесия (SPEC инв. 102): списъкът с модулите се чете пак, без повторни опити. */
describe('the query client and MODULE_OFF', () => {
  const seed = () => {
    const client = createQueryClient();
    client.setQueryData(['modules'], { contractVersion: 'x', modules: [] });
    return client;
  };

  it('a MODULE_OFF answer invalidates the module list once, without retries', async () => {
    const client = seed();
    let calls = 0;
    await expect(
      client.fetchQuery({
        queryKey: ['pallets', 'vouchers'],
        queryFn: () => {
          calls += 1;
          throw new ApiError(409, 'MODULE_OFF');
        },
      }),
    ).rejects.toThrow('MODULE_OFF');
    expect(calls).toBe(1);
    expect(client.getQueryState(['modules'])?.isInvalidated).toBe(true);
  });

  it('a failed change with MODULE_OFF does the same; other errors leave the list alone', async () => {
    const client = seed();
    const run = (code: string) =>
      client
        .getMutationCache()
        .build(client, {
          mutationFn: () => Promise.reject(new ApiError(409, code)),
        })
        .execute(undefined)
        .catch(() => undefined);
    await run('VOUCHER_CLOSED');
    expect(client.getQueryState(['modules'])?.isInvalidated).toBe(false);
    await run('MODULE_OFF');
    expect(client.getQueryState(['modules'])?.isInvalidated).toBe(true);
  });
});
