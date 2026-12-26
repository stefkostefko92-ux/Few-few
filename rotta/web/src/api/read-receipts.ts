import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** „Letta“ на фирмата (SPEC инв. 86): изключена по подразбиране, включва я само OWNER. */
export const ReadReceiptsView = z.object({
  enabled: z.boolean(),
  noticeDate: z.string().nullable(),
  since: z.string().nullable(),
});
export type ReadReceiptsView = z.infer<typeof ReadReceiptsView>;
const Answer = z.object({ readReceipts: ReadReceiptsView });

export interface ReadReceiptsInput {
  enabled: boolean;
  noticeDate?: string;
  password: string;
  totpCode: string;
}

const key = ['read-receipts'] as const;

export const useReadReceipts = () =>
  useQuery({
    queryKey: key,
    queryFn: () => api('GET', '/read-receipts', Answer).then((r) => r.readReceipts),
  });

export function useSaveReadReceipts() {
  const qc = useQueryClient();
  return useMutation({
    // Паролата и кодът не остават в кеша на заявките.
    gcTime: 0,
    mutationFn: (body: ReadReceiptsInput) =>
      api('PUT', '/read-receipts', Answer, body).then((r) => r.readReceipts),
    // /me носи дали знаците „Letta“ се показват в курса.
    onSuccess: (view) => {
      qc.setQueryData(key, view);
      return qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}
