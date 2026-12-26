import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * Договорът за превоз с клиента (SPEC инв. 90; чл. 6 D.Lgs. 286/2005): писмен ли е и кои букви от ал. 3 има.
 * От него зависи делът на горивото във фактурата; пише и чете MANAGER+.
 */
export const CONTRACT_ELEMENTS = ['a', 'b', 'c', 'c-bis', 'd', 'e', 'e-bis'] as const;
export type ContractElement = (typeof CONTRACT_ELEMENTS)[number];

const Contract = z.object({
  id: z.string(),
  validFrom: z.string(),
  written: z.boolean(),
  elements: z.array(z.enum(CONTRACT_ELEMENTS)),
  note: z.string().nullable(),
  /** Съгласието за subvezione (чл. 6-ter D.Lgs. 286/2005; SPEC инв. 95). */
  subcontractConsent: z.boolean().optional(),
  createdAt: z.string(),
});
export type TransportContract = z.infer<typeof Contract>;

export interface ContractInput {
  validFrom: string;
  written: boolean;
  elements: ContractElement[];
  note: string | null;
  subcontractConsent: boolean;
}

const key = (customerId: string) => ['contracts', customerId] as const;

export const useContracts = (customerId: string) =>
  useQuery({
    queryKey: key(customerId),
    queryFn: () =>
      api(
        'GET',
        `/customers/${customerId}/contracts`,
        z.object({ contracts: z.array(Contract) }),
      ).then((r) => r.contracts),
  });

function useContractChange<T>(customerId: string, fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key(customerId) });
      // The drafts' fuel share depends on the contract: they are read again.
      void qc.invalidateQueries({ queryKey: ['invoices'] });
    },
  });
}

export const useAddContract = (customerId: string) =>
  useContractChange(customerId, (b: ContractInput) =>
    api('POST', `/customers/${customerId}/contracts`, z.object({ contract: Contract }), b),
  );

export const useDeleteContract = (customerId: string) =>
  useContractChange(customerId, (id: string) =>
    api('DELETE', `/customers/${customerId}/contracts/${id}`, z.object({ ok: z.literal(true) })),
  );

/** The letters of art. 6 c. 3 missing from a contract marked as written. */
export const missingElements = (elements: readonly ContractElement[]): ContractElement[] =>
  CONTRACT_ELEMENTS.filter((e) => !elements.includes(e));
